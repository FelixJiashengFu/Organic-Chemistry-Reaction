"""Typed functions on one long-lived Node.js process.

:func:`organic_chemistry_reaction.ochem` starts Node for every call. The functions here
share one process, started on the first call and closed when Python exits, so that a call
costs well under a millisecond:

>>> analyze("CCO").formula  # doctest: +SKIP
'C2H6O'
>>> verify("spec.json").raise_if_failed()  # doctest: +SKIP

Input the engine rejects raises :class:`ChemInputError`. All functions may be called from
several threads (calls wait for each other); for parallel work, or for another time limit,
give each worker its own :class:`Engine` through the ``engine`` argument.

类型化接口：所有函数共用一个常驻的 Node.js 进程，不必每次重新启动。
"""

from __future__ import annotations

import atexit
import html
import itertools
import json
import os
import queue
import subprocess
import sys
import threading
import time
import weakref
from dataclasses import dataclass, field
from pathlib import Path
from typing import (
    IO, Any, Callable, Dict, Iterable, Iterator, Literal, Mapping, Optional, Sequence, Tuple, Union, overload,
)

from ._node import find_node, node_env
from ._paths import ochem_script

__all__ = [
    "ArrowSuggestion",
    "AtomChange",
    "AtomMapping",
    "AtomPair",
    "AtomState",
    "Balance",
    "Balanced",
    "BondChange",
    "ChemInputError",
    "Classification",
    "Draft",
    "Engine",
    "EngineError",
    "EngineTimeoutError",
    "Molecule",
    "ReactionCenter",
    "Verification",
    "VerificationError",
    "analyze",
    "analyze_many",
    "balance",
    "check",
    "classify",
    "draft",
    "map_reaction",
    "page",
    "reaction_center",
    "render",
    "suggest_arrows",
    "to_cdxml",
    "verify",
]

#: A mechanism specification: the JSON object itself, or the path of a JSON file.
Spec = Union[Mapping[str, Any], str, "os.PathLike[str]"]
#: One mechanism frame: dot-separated mapped SMILES, a list of species, or a frame of a specification.
Frame = Union[str, Sequence[Any], Mapping[str, Any]]


class ChemInputError(ValueError):
    """The engine cannot use this input. ``kind`` is the engine's error type, such as ``"ChemError"``."""

    def __init__(self, message: str, kind: str = "ChemError") -> None:
        super().__init__(message)
        self.kind = kind


class VerificationError(ChemInputError):
    """The mechanism did not pass verification. ``errors`` lists the failed checks."""

    def __init__(self, message: str, errors: Tuple[str, ...] = ()) -> None:
        super().__init__(message, "VerificationError")
        self.errors = errors


class EngineError(RuntimeError):
    """The Node.js process failed; the input is not to blame."""


class EngineTimeoutError(EngineError, TimeoutError):
    """No answer within the time limit. The process was stopped; the next call starts a new one."""


# ───────── the process ─────────


def _forward(stream: IO[bytes], receive: Callable[[bytes], None]) -> None:
    with stream:
        for chunk in iter(lambda: stream.read(65536), b""):
            receive(chunk)


class _Process:
    """One Node.js process. Threads read its output, so that waiting can time out on Windows as well."""

    def __init__(self) -> None:
        flags = 0
        if sys.platform == "win32":
            flags = subprocess.CREATE_NO_WINDOW  # or a console window stays open next to a notebook
        # Unbuffered: a forked child must not inherit half a line, nor a lock held by a reader thread.
        self.popen = subprocess.Popen(
            [find_node(), str(ochem_script().with_name("batch.mjs"))],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            bufsize=0, env=node_env(), creationflags=flags,
        )
        assert self.popen.stdin and self.popen.stdout and self.popen.stderr
        self._stdin = self.popen.stdin
        self._streams = (self.popen.stdin, self.popen.stdout, self.popen.stderr)
        self._replies: "queue.SimpleQueue[Optional[bytes]]" = queue.SimpleQueue()  # None: the process has ended
        self._line = bytearray()
        self._log = b""
        self._log_reader = threading.Thread(target=_forward, args=(self.popen.stderr, self._note), daemon=True)
        self._log_reader.start()
        threading.Thread(target=self._read, args=(self.popen.stdout,), daemon=True).start()

    def _note(self, chunk: bytes) -> None:
        self._log = (self._log + chunk)[-2000:]

    def _split(self, chunk: bytes) -> None:
        head, newline, rest = chunk.partition(b"\n")
        self._line += head
        while newline:
            self._replies.put(bytes(self._line))
            self._line.clear()
            head, newline, rest = rest.partition(b"\n")
            self._line += head

    def _read(self, stream: IO[bytes]) -> None:
        try:
            _forward(stream, self._split)
        finally:
            self._replies.put(None)

    def ask(self, line: bytes, timeout: Optional[float]) -> Optional[bytes]:
        """Send one request; return the reply line, or None if the process has ended."""
        deadline = None if timeout is None else time.monotonic() + timeout
        late = threading.Event()  # set by whoever notices first; comparing clocks alone misses a few ms on Windows

        def expire() -> None:
            late.set()
            self.popen.kill()

        guard = None
        if timeout is not None and len(line) > 4096:  # more than a pipe surely holds: writing may block
            guard = threading.Timer(timeout, expire)
            guard.daemon = True
            guard.start()
        try:
            rest = memoryview(line)
            while rest:
                rest = rest[self._stdin.write(rest):]
        except OSError:  # nobody reads any more
            self.popen.kill()
        finally:
            if guard:
                guard.cancel()
        try:
            reply = self._replies.get(timeout=None if deadline is None else max(0.0, deadline - time.monotonic()))
        except queue.Empty:
            reply = None
            late.set()
        if reply is None and (late.is_set() or (deadline is not None and time.monotonic() >= deadline)):
            raise EngineTimeoutError(f"no answer from the engine within {timeout:g} s")
        return reply

    def stop(self) -> None:
        # Killing loses nothing (every request is a pure calculation) and never waits for a busy process.
        self.popen.kill()
        try:
            self.popen.wait(5)
        except subprocess.TimeoutExpired:
            pass
        self._stdin.close()

    def last_words(self) -> str:
        self._log_reader.join(1)
        return f"exit code {self.popen.returncode}. {self._log.decode('utf-8', 'replace').strip()}".strip()

    def abandon(self) -> None:
        """In a forked child: let go of the parent's process without touching it."""
        for stream in self._streams:
            stream.close()
        self.popen.poll()  # not our child, so this only marks it as finished


_engines: "weakref.WeakSet[Engine]" = weakref.WeakSet()


class Engine:
    """A Node.js process that answers requests one after another.

    It starts on the first call, is replaced if it dies, and stops with :meth:`close`, at the
    end of a ``with`` block, or when Python exits. After ``close`` the next call starts a new
    process. ``timeout`` is the limit for one call in seconds (None: no limit). It does not count the
    time spent waiting for a call from another thread, but it does count the start of Node, so
    a limit below about one second may be too short for the first call.

    An engine may be shared between threads. A forked child process starts its own Node.

    >>> with Engine(timeout=10) as engine:  # doctest: +SKIP
    ...     analyze("CCO", engine=engine)
    ...     engine.call("groups", smiles="CC(=O)O")
    """

    def __init__(self, *, timeout: Optional[float] = 120.0) -> None:
        self.timeout = timeout
        self._ids = itertools.count(1)
        self._lock = threading.Lock()
        self._process: Optional[_Process] = None
        self._stop: Callable[[], Any] = lambda: None
        _engines.add(self)

    def call(self, op: str, *, timeout: Optional[float] = None, **fields: Any) -> Any:
        """Send one ``ochem batch`` request and return its ``result`` as plain JSON data.

        ``op`` is one of analyze, groups, compare, check, classify, balance, draft, arrows, verify,
        render, page, cdxml; ``ochem batch --help`` lists the fields each one needs. ``timeout``
        replaces the engine's own limit for this call.
        """
        request = next(self._ids)
        # allow_nan: JSON has no NaN; ASCII escapes: a lone surrogate cannot be written as UTF-8
        line = json.dumps({**fields, "op": op, "id": request}, allow_nan=False).encode("ascii") + b"\n"
        with self._lock:
            reply = self._ask(line, self.timeout if timeout is None else timeout)
        answer = json.loads(reply)
        if answer["id"] != request:
            self.close()
            raise EngineError(f"answer {answer['id']} to request {request}")
        if answer["ok"]:
            return answer["result"]
        raise ChemInputError(answer["error"]["message"], answer["error"]["type"])

    def _ask(self, line: bytes, timeout: Optional[float]) -> bytes:
        for _ in range(2):  # a process that died, even while working on this request, is replaced once
            _park_at_exit()
            if self._process is None or self._process.popen.poll() is not None:
                self._stop()
                self._process = _Process()
                self._stop = finalizer = weakref.finalize(self, self._process.stop)
                finalizer.atexit = False  # _at_exit does it, after telling waiting threads
                _park_at_exit()
            process = self._process
            try:
                reply = process.ask(line, timeout)
            except BaseException:  # time limit or Ctrl-C: a late reply must not answer the next request
                self._stop()
                self._process = None
                raise
            if reply is not None:
                return reply
            self._stop()
        _park_at_exit()
        raise EngineError(f"the engine stopped twice while working on this request: {process.last_words()}")

    def close(self) -> None:
        """Stop the process, after the call that is running in another thread, if any."""
        with self._lock:
            self._stop()
            self._process = None

    def __enter__(self) -> "Engine":
        return self

    def __exit__(self, *_: object) -> None:
        self.close()

    def _forked(self) -> None:
        # The lock may have been held by a thread that does not exist in the child.
        self._lock = threading.Lock()
        if isinstance(self._stop, weakref.finalize):
            self._stop.detach()
        self._stop = lambda: None
        if self._process:
            self._process.abandon()
            self._process = None


_exiting = False


def _at_exit() -> None:
    """Stop every process, without waiting for the locks of daemon threads that are still calling."""
    global _exiting
    _exiting = True
    for engine in list(_engines):
        if engine._process:
            engine._process.stop()  # not engine._stop: finalizers do nothing once weakref has shut down


def _park_at_exit() -> None:
    """Hold a daemon thread whose process was stopped because Python ends.

    It must not start Node again, and the traceback of an exception could abort the interpreter.
    """
    if _exiting and threading.current_thread().daemon:
        threading.Event().wait()


atexit.register(_at_exit)


def _after_fork() -> None:
    for engine in list(_engines):
        engine._forked()


if hasattr(os, "register_at_fork"):
    os.register_at_fork(after_in_child=_after_fork)

_shared = Engine()


def _call(engine: Optional[Engine], op: str, **fields: Any) -> Any:
    return (engine or _shared).call(op, **fields)


# ───────── results ─────────


def _raw() -> Any:
    return field(repr=False, compare=False)


@dataclass(frozen=True)
class Molecule:
    """Result of :func:`analyze`. A notebook shows its structure. ``raw`` is the full JSON report."""

    smiles: str
    formula: str
    charge: int
    molecular_weight: float
    unsaturation: float
    ok: bool
    issues: Tuple[str, ...]
    raw: Mapping[str, Any] = _raw()

    def _repr_svg_(self) -> str:
        # Dark ink needs a light ground in a dark notebook.
        return render(self.smiles).replace('style="', 'style="background:#fff;', 1)


@dataclass(frozen=True)
class AtomState:
    """H excludes separately drawn hydrogen atoms. Unknown metal counts are None."""

    charge: int
    h: int
    nonbonding: Optional[int]
    unpaired: Optional[int]


@dataclass(frozen=True)
class AtomChange:
    """A mapped atom's local state before and after the reaction."""

    map: int
    el: str
    isotope: Optional[int]
    before: AtomState
    after: AtomState

    @classmethod
    def _decode(cls, data: Mapping[str, Any]) -> AtomChange:
        return cls(data["map"], data["el"], data.get("isotope"), AtomState(**data["before"]), AtomState(**data["after"]))


@dataclass(frozen=True)
class BondChange:
    """Before and after are bond orders. Zero means the bond is absent."""

    maps: Tuple[int, int]
    elements: Tuple[str, str]
    kind: Literal["formed", "broken", "order"]
    before: int
    after: int

    @classmethod
    def _decode(cls, data: Mapping[str, Any]) -> BondChange:
        return cls(tuple(data["maps"]), tuple(data["elements"]), data["kind"], data["before"], data["after"])


@dataclass(frozen=True)
class MappingCost:
    """Contributions to the structural score, in arbitrary units. Lower is preferred."""

    hydrogen: int
    charge: int
    unpaired: int
    aromatic: int
    broken: int
    formed: int
    order: int
    total: int


@dataclass(frozen=True)
class MappingCandidate:
    """One returned mapping in the order of the primary reaction and its alternatives."""

    cost: MappingCost
    maps: Tuple[int, ...]
    bonds: Tuple[BondChange, ...]
    atoms: Tuple[AtomChange, ...]


@dataclass(frozen=True)
class AtomDestination:
    """Product indices for one map in each candidate, all zero-based.

    ``right`` indexes the whole product graph, ``components`` indexes products,
    and ``positions`` indexes atoms within their connected components.
    """

    map: int
    el: str
    isotope: Optional[int]
    right: Tuple[int, ...]
    components: Tuple[int, ...]
    positions: Tuple[int, ...]
    tracer: Optional[int] = None


@dataclass(frozen=True)
class IsotopeProbe:
    """Hypothetical isotope replay. The chosen destination was assumed, not measured."""

    map: int
    index: int
    el: str
    isotope: int
    reaction: str
    center: ReactionCenter


@dataclass(frozen=True)
class MappingAnalysis:
    """Comparison of the returned candidates only, even when truncated.

    ``common_maps`` means a site participates in every displayed mapping.
    Only ``common_bonds`` and ``common_atoms`` require identical edits there.
    The scores cannot identify an experimental mechanism or atom origin.
    """

    method: Literal["branch_and_bound", "ring_projection", "chain_projection"]
    truncated: bool
    candidates: Tuple[MappingCandidate, ...]
    common_maps: Tuple[int, ...]
    variable_maps: Tuple[int, ...]
    common_bonds: Tuple[BondChange, ...]
    common_atoms: Tuple[AtomChange, ...]
    products: Tuple[str, ...]
    destinations: Tuple[AtomDestination, ...]
    probe: Optional[IsotopeProbe] = None

    @classmethod
    def _decode(cls, data: Mapping[str, Any]) -> MappingAnalysis:
        p = data.get("probe")
        return cls(
            data["method"], data["truncated"],
            tuple(MappingCandidate(
                MappingCost(**c["cost"]), tuple(c["maps"]),
                tuple(BondChange._decode(b) for b in c["bonds"]),
                tuple(AtomChange._decode(a) for a in c["atoms"]),
            ) for c in data["candidates"]),
            tuple(data["commonMaps"]), tuple(data["variableMaps"]),
            tuple(BondChange._decode(b) for b in data["commonBonds"]),
            tuple(AtomChange._decode(a) for a in data["commonAtoms"]),
            tuple(data["products"]),
            tuple(AtomDestination(
                d["map"], d["el"], d.get("isotope"), tuple(d["right"]), tuple(d["components"]), tuple(d["positions"]),
                d.get("tracer"),
            ) for d in data["destinations"]),
            IsotopeProbe(p["map"], p["index"], p["el"], p["isotope"], p["reaction"],
                         ReactionCenter._decode(p["center"])) if p else None,
        )


@dataclass(frozen=True)
class AtomPair:
    """One atom map and its zero-based indices in the reactant and product graphs.

    Indices span all dot-separated molecules on that side and exclude agents.
    """

    map: int
    left: int
    right: int
    el: str


@dataclass(frozen=True)
class AtomMapping:
    """Atom correspondence returned by :func:`map_reaction`.

    ``reaction`` holds mapped reaction SMILES when available. ``symmetry_collapsed``
    records whether the engine merged symmetry-equivalent assignments. A separate
    ``ambiguous`` flag indicates that equally ranked candidates remain. Inspect
    ``alternatives`` and ``truncated`` before using an inferred correspondence.
    ``reason`` explains a skipped search.
    """

    source: Literal["inferred", "provided", "none"]
    reaction: Optional[str]
    reason: Literal[
        "inferred", "provided", "disabled", "unbalanced", "atom_inventory", "size_limit", "search_limit", "invalid",
    ]
    ambiguous: bool
    truncated: bool
    alternatives: Tuple[str, ...]
    pairs: Tuple[AtomPair, ...]
    note: str
    raw: Mapping[str, Any] = _raw()
    symmetry_collapsed: bool = False
    analysis: Optional[MappingAnalysis] = None

    @classmethod
    def _decode(cls, data: Mapping[str, Any]) -> AtomMapping:
        return cls(
            data["source"], data["reaction"], data["reason"], data["ambiguous"], data["truncated"],
            tuple(data["alternatives"]),
            tuple(AtomPair(p["map"], p["left"], p["right"], p["el"]) for p in data["pairs"]),
            data.get("note", ""), data, symmetry_collapsed=data.get("symmetryCollapsed", False),
            analysis=MappingAnalysis._decode(data["analysis"]) if data.get("analysis") else None,
        )


@dataclass(frozen=True)
class ReactionCenter:
    """Net changes at supplied or inferred maps. An empty partial result does not rule out changes.

    The maps tuple includes every changed bond endpoint, even when the atom's local
    electron count is unchanged. The atoms tuple lists only changed local states.
    ``mapping`` records how atoms were paired. Net changes alone cannot establish
    stereochemistry or a reaction pathway.
    """

    status: Literal["complete", "partial", "unmapped", "invalid"]
    reason: str
    matched: int
    maps: Tuple[int, ...]
    missing_left: Tuple[int, ...]
    missing_right: Tuple[int, ...]
    bonds: Tuple[BondChange, ...]
    atoms: Tuple[AtomChange, ...]
    ignored_kekule_bonds: int
    raw: Mapping[str, Any] = _raw()

    @property
    def mapping(self) -> AtomMapping:
        """The correspondence and any alternative assignments from this check."""
        return AtomMapping._decode(self.raw["mapping"])

    @property
    def mapped_reaction(self) -> Optional[str]:
        """Mapped reaction SMILES, or None if mapping was unavailable."""
        return self.mapping.reaction

    @classmethod
    def _decode(cls, data: Mapping[str, Any]) -> ReactionCenter:
        return cls(
            data["status"], data["reason"], data["matched"], tuple(data["maps"]),
            tuple(data["missingLeft"]), tuple(data["missingRight"]),
            tuple(BondChange._decode(b) for b in data["bonds"]),
            tuple(AtomChange._decode(a) for a in data["atoms"]),
            data["ignoredKekuleBonds"], data,
        )


@dataclass(frozen=True)
class Balance:
    """Result of :func:`check`. ``difference`` is products minus reactants, per element."""

    reaction: str
    balanced: bool
    issues: Tuple[str, ...]
    difference: Mapping[str, int] = field(hash=False)
    raw: Mapping[str, Any] = _raw()

    @property
    def center(self) -> ReactionCenter:
        """The atom-map comparison from the same check, without another engine call."""
        return ReactionCenter._decode(self.raw["center"])


@dataclass(frozen=True)
class Balanced:
    """Result of :func:`balance`, best proposal first.

    ``status`` is already_balanced, balanced, completed (species marked ``*`` in ``equations``
    were added by the program and are only proposals), not_unique (``raw["examples"]`` holds some
    of the many solutions) or impossible; ``detail`` explains it where needed. An entry of
    ``reactions`` is None when the solution contains electrons.
    """

    reaction: str
    status: str
    equations: Tuple[str, ...]
    reactions: Tuple[Optional[str], ...]
    detail: Optional[str]
    raw: Mapping[str, Any] = _raw()


@dataclass(frozen=True)
class Classification:
    """Result of :func:`classify`. ``label`` is None when the model declines; ``reason`` says why.

    The scores rank the candidates. They are not probabilities.
    """

    reaction: str
    label: Optional[str]
    reason: Optional[str]
    candidates: Tuple[Tuple[str, float], ...]
    raw: Mapping[str, Any] = _raw()


@dataclass(frozen=True)
class Verification:
    """Result of :func:`verify`. A notebook shows every frame and the failed checks.

    ``skipped`` lists the checks that could not be made; they count in ``total`` but not in ``passed``.
    """

    ok: bool
    errors: Tuple[str, ...]
    warnings: Tuple[str, ...]
    passed: int
    total: int
    skipped: Tuple[str, ...]
    raw: Mapping[str, Any] = _raw()

    def raise_if_failed(self) -> "Verification":
        """Raise :class:`VerificationError` unless ``ok``; otherwise return this object."""
        if not self.ok:
            raise VerificationError("; ".join(self.errors), self.errors)
        return self

    def _repr_html_(self) -> str:
        frames = "".join(
            f'<figure style="margin:0">{f.get("svg") or html.escape(f.get("error") or "")}'
            f"<figcaption>{i}. {html.escape(str(f['title']))}</figcaption></figure>"
            for i, f in enumerate(self.raw["frames"], 1)
        )
        failed = "".join(
            f'<li style="color:{color}">{html.escape(text)}</li>'
            for color, texts in (("#b3261e", self.errors), ("#8a5300", self.warnings), ("#5b6068", self.skipped)) for text in texts
        )
        return (
            '<div style="background:#fff;color:#1c1e22;padding:8px">'
            f"<p>{'Verified' if self.ok else '<b>Not verified</b>'}: {self.passed}/{self.total} checks passed"
            f"{f', {len(self.skipped)} not checked' if self.skipped else ''}</p>"
            f"{f'<ul>{failed}</ul>' if failed else ''}"
            f'<div style="display:flex;flex-wrap:wrap;gap:16px">{frames}</div></div>'
        )


@dataclass(frozen=True)
class Draft:
    """Result of :func:`draft`: a specification to complete by hand. ``ok`` tells whether it verifies.

    ``warnings`` lists the steps that look like several real steps drawn as one.
    """

    spec: Mapping[str, Any] = field(hash=False)
    ok: bool
    warnings: Tuple[str, ...]
    steps: Tuple[Mapping[str, Any], ...] = field(hash=False)
    raw: Mapping[str, Any] = _raw()


@dataclass(frozen=True)
class ArrowSuggestion:
    """Result of :func:`suggest_arrows`.

    The arrows are consistent with the two frames; that is no evidence for the pathway.
    ``alternatives`` holds the other arrow sets that balance equally well. ``warnings`` says when
    the step looks like several real steps drawn as one. Without arrows ``detail`` says why, for
    instance which atoms need a map number.
    """

    ok: bool
    reason: str
    detail: Optional[str]
    warnings: Tuple[str, ...]
    arrows: Tuple[Mapping[str, Any], ...] = field(hash=False)
    alternatives: Tuple[Tuple[Mapping[str, Any], ...], ...] = field(hash=False)
    raw: Mapping[str, Any] = _raw()


# ───────── functions ─────────


def _load(spec: Spec) -> Dict[str, Any]:
    if isinstance(spec, Mapping):
        return dict(spec)
    loaded = json.loads(Path(spec).read_text(encoding="utf-8-sig"))
    if not isinstance(loaded, dict):
        raise ChemInputError(f"{os.fspath(spec)} does not contain a JSON object")
    return loaded


def _given(**options: Any) -> Dict[str, Any]:
    return {name: value for name, value in options.items() if value is not None}


def _messages(issues: Iterable[Mapping[str, Any]]) -> Tuple[str, ...]:
    return tuple(issue["msg"] for issue in issues)


def _failed(checks: Iterable[Mapping[str, Any]], level: str) -> Tuple[str, ...]:
    return tuple(f"{c['name']}：{c['detail']}" for c in checks if not c["ok"] and c["level"] == level)


def _passed(result: Mapping[str, Any]) -> Mapping[str, Any]:
    """The result of a page or CDXML request, unless the mechanism failed verification."""
    if "errors" in result:
        errors = _failed(result["errors"], "error")
        raise VerificationError("; ".join(errors), errors)
    return result


def analyze(smiles: str, *, engine: Optional[Engine] = None) -> Molecule:
    """Formula, charge, molecular weight, unsaturation and electron bookkeeping of a SMILES."""
    if not isinstance(smiles, str):  # such as the NaN or pandas.NA of an empty table cell
        raise ChemInputError(f"a SMILES must be a string, not {smiles!r}", "TypeError")
    raw = _call(engine, "analyze", smiles=smiles)
    return Molecule(
        smiles, raw["formula"], raw["charge"], float(raw["molecularWeight"]), float(raw["unsaturation"]),
        raw["ok"], _messages(raw["issues"]), raw,
    )


@overload
def analyze_many(
    smiles: Iterable[str], *, errors: Literal["raise"] = ..., engine: Optional[Engine] = ...
) -> Iterator[Molecule]: ...
@overload
def analyze_many(
    smiles: Iterable[str], *, errors: Literal["return"], engine: Optional[Engine] = ...
) -> Iterator[Union[Molecule, ChemInputError]]: ...
def analyze_many(
    smiles: Iterable[str], *, errors: Literal["raise", "return"] = "raise", engine: Optional[Engine] = None
) -> Iterator[Union[Molecule, ChemInputError]]:
    """Analyze one SMILES after another, lazily and in order.

    With ``errors="return"`` an unusable SMILES, or a missing value such as NaN, yields its
    :class:`ChemInputError` and the rest go on; by default it is raised.
    """
    if isinstance(smiles, str):  # would be read letter by letter
        raise TypeError("analyze_many takes several SMILES; use analyze for one")
    if errors not in ("raise", "return"):
        raise ValueError(f"errors must be 'raise' or 'return', not {errors!r}")
    return _analyze_many(smiles, errors == "return", engine)


def _analyze_many(
    smiles: Iterable[str], tolerant: bool, engine: Optional[Engine]
) -> Iterator[Union[Molecule, ChemInputError]]:
    for number, one in enumerate(smiles, 1):
        try:
            result: Union[Molecule, ChemInputError] = analyze(one, engine=engine)
        except ChemInputError as error:
            if not tolerant:
                raise ChemInputError(f"item {number}, {one!r}: {error}", error.kind) from None
            result = error
        yield result


def check(
    reaction: str, *, auto_map: bool = True, explain_mapping: bool = False,
    probe_map: Optional[int] = None, probe_index: Optional[int] = None, engine: Optional[Engine] = None,
) -> Balance:
    """Check conservation of elements, isotopes, charge and electrons.

    When both sides lack atom maps, the engine tries to match the atoms of a
    balanced reaction. Pass ``auto_map=False`` to use only the maps in the input.
    The original SMILES remain in ``reaction``. See ``center.mapping`` for the result.
    Set ``explain_mapping=True`` to compare the returned inferred candidates
    in ``center.mapping.analysis``. Supplied and skipped maps have no analysis.
    With ``probe_map=N``, assume the destination of inferred map N in the
    zero-based ``probe_index`` (default 0), label both endpoints and re-map.
    This is a hypothetical comparison, not independent evidence.
    """
    if not isinstance(auto_map, bool):
        raise ChemInputError("auto_map must be a boolean", "TypeError")
    if not isinstance(explain_mapping, bool):
        raise ChemInputError("explain_mapping must be a boolean", "TypeError")
    options: dict[str, Any] = {"autoMap": auto_map, "explainMapping": explain_mapping}
    if probe_map is not None:
        if type(probe_map) is not int or not 1 <= probe_map <= 2048 or not auto_map:
            raise ChemInputError("probe_map requires auto_map=True and an integer map from 1 to 2048", "TypeError")
        options["probeMap"] = probe_map
    if probe_index is not None:
        if type(probe_index) is not int or not 0 <= probe_index <= 3 or probe_map is None:
            raise ChemInputError("probe_index requires probe_map and a zero-based index from 0 to 3", "TypeError")
        options["probeIndex"] = probe_index
    raw = _call(engine, "check", reaction=reaction, options=options)
    return Balance(reaction, raw["balanced"], _messages(raw["issues"]), raw["difference"], raw)


def reaction_center(
    reaction: str, *, auto_map: bool = True, explain_mapping: bool = False,
    probe_map: Optional[int] = None, probe_index: Optional[int] = None, engine: Optional[Engine] = None,
) -> ReactionCenter:
    """Return net bond and atom changes. Set ``auto_map=False`` to skip inference.

    >>> reaction_center("CBr.[OH-]>>CO.[Br-]").maps  # doctest: +SKIP
    (1, 2, 3)
    """
    return check(reaction, auto_map=auto_map, explain_mapping=explain_mapping,
                 probe_map=probe_map, probe_index=probe_index, engine=engine).center


def map_reaction(
    reaction: str, *, explain_mapping: bool = False, probe_map: Optional[int] = None,
    probe_index: Optional[int] = None, engine: Optional[Engine] = None,
) -> AtomMapping:
    """Read existing atom maps or propose a mapping for a fully unmapped reaction.

    Supplied numbers, including partial maps, are preserved. Inference requires
    balanced sides with matching explicit atom inventories, including isotopes.
    Each side can have at most 2048 graph atoms, counting explicit hydrogen atoms.
    Larger inputs return ``size_limit``. A bounded search that cannot confirm the
    best score returns ``search_limit``. Both leave ``reaction`` unset.
    For a reaction already checked, use ``result.center.mapping`` to reuse it.
    With ``explain_mapping=True``, successful inference includes a typed
    comparison of candidate scores, common edits and product destinations.
    Use ``probe_map`` with an optional ``probe_index`` to test a hypothetical
    isotope constraint as described by :func:`check`.
    """
    return reaction_center(reaction, explain_mapping=explain_mapping,
                           probe_map=probe_map, probe_index=probe_index, engine=engine).mapping


def balance(
    reaction: str, *, medium: Optional[Literal["acid", "base"]] = None, extra: bool = True,
    engine: Optional[Engine] = None,
) -> Balanced:
    """Find the coefficients, and small missing species if ``extra``.

    ``medium`` balances a redox half-reaction with water, H+ (acid) or HO- (base) and electrons.
    """
    raw = _call(engine, "balance", reaction=reaction, options=_given(medium=medium, extra=extra))
    solutions = raw["solutions"]
    return Balanced(
        reaction, raw["status"], tuple(s["equation"] for s in solutions),
        tuple(s["reactionSmiles"] for s in solutions), raw.get("detail"), raw,
    )


def classify(reaction: str, *, engine: Optional[Engine] = None) -> Classification:
    """Name the reaction family with the offline model (20 teaching families)."""
    raw = _call(engine, "classify", reaction=reaction)
    candidates = tuple((c["label"], float(c["score"])) for c in raw["candidates"])
    return Classification(reaction, raw["label"], raw["reason"], candidates, raw)


def verify(spec: Spec, *, engine: Optional[Engine] = None) -> Verification:
    """Check a mechanism frame by frame: structures, conservation and every curved arrow."""
    raw = _call(engine, "verify", spec=_load(spec), svg=True)
    summary = raw["summary"]
    return Verification(
        raw["ok"], _failed(raw["checks"], "error"), _failed(raw["checks"], "warning"),
        summary["passed"], summary["total"], _failed(raw["checks"], "skipped"), raw,
    )


def draft(chain: str, *, title: Optional[str] = None, engine: Optional[Engine] = None) -> Draft:
    """Draft a specification with curved arrows from mapped frames, ``"frame 1>>frame 2>>frame 3"``."""
    raw = _call(engine, "draft", reaction=chain, options=_given(title=title))
    warnings = tuple(f"{s['frame']}: {w['message']}" for s in raw["steps"] for w in s.get("warnings", ()))
    return Draft(raw["spec"], raw["verify"]["ok"], warnings, tuple(raw["steps"]), raw)


def suggest_arrows(before: Frame, after: Frame, *, engine: Optional[Engine] = None) -> ArrowSuggestion:
    """Derive the curved arrows that turn one mapped frame into the next."""
    raw = _call(engine, "arrows", before=before, after=after)
    return ArrowSuggestion(
        raw["ok"], raw["reason"], raw.get("detail"), tuple(w["message"] for w in raw["warnings"]),
        tuple(raw["arrows"]), tuple(tuple(a) for a in raw["alternatives"]), raw,
    )


def render(
    smiles: str, *, highlight: Optional[Mapping[int, str]] = None, show_maps: bool = False,
    lone_pairs: Optional[bool] = None, standalone: bool = False, engine: Optional[Engine] = None,
) -> str:
    """Draw a structure as SVG text.

    ``highlight`` maps atom map numbers to purple, teal, amber or blue: ``{1: "teal"}`` rings the
    carbon of ``[CH3:1]O``. ``standalone`` adds the XML header and the light and dark colours that
    ``ochem render -o`` writes to a file.
    """
    options = _given(highlight=None if highlight is None else dict(highlight), showMaps=show_maps, lonePairs=lone_pairs)
    svg: str = _call(engine, "render", smiles=smiles, options=options, standalone=standalone)["svg"]
    return svg


def page(
    spec: Spec, *, home_url: Optional[str] = None, force: bool = False, engine: Optional[Engine] = None
) -> str:
    """Build the single-file offline HTML page of a mechanism.

    A mechanism that fails verification raises :class:`VerificationError`; ``force`` builds the
    page anyway, with the failed checks on it.
    """
    options = _given(homeUrl=home_url, force=force)
    text: str = _passed(_call(engine, "page", spec=_load(spec), options=options))["html"]
    return text


def to_cdxml(
    source: Spec, *, frames: Optional[Sequence[int]] = None, lone_pairs: Optional[bool] = None,
    engine: Optional[Engine] = None,
) -> str:
    """Editable ChemDraw CDXML of a SMILES or of a mechanism (all frames, or those numbered in ``frames``).

    A string is read as a SMILES unless it ends in ``.json``.
    """
    options = _given(frames=None if frames is None else list(frames), lonePairs=lone_pairs)
    if options.get("frames") == []:  # the engine would take all of them
        raise ValueError("frames is empty")
    fields: Dict[str, Any]
    if isinstance(source, str) and not source.lower().endswith(".json"):
        if frames is not None:
            raise ValueError("frames applies to a mechanism, not to a SMILES")
        fields = {"smiles": source}
    else:
        fields = {"spec": _load(source)}
    text: str = _passed(_call(engine, "cdxml", options=options, **fields))["cdxml"]
    return text
