# ReShiki browser editor 0.18.0

This directory carries [Ameyanagi/ReShiki](https://github.com/Ameyanagi/ReShiki/tree/aada73784491be25d80f9780b25db5370087c750/packages/editor) browser code and the precompiled Rust/WebAssembly editor and worker from [@ameyanagi/reshiki 0.18.0](https://www.npmjs.com/package/@ameyanagi/reshiki/v/0.18.0). The npm release records Git revision `aada73784491be25d80f9780b25db5370087c750`.

- `src/` holds the upstream mounting API, declarations and browser helpers. Their original import paths refer to the npm layout. The application build resolves these paths when embedding the modules.
- `runtime/` holds the generated JavaScript from npm's `dist/editor` and `dist/worker` directories and their matching WASM bytes, compressed with gzip for offline distribution.
- `licenses/` preserves all five upstream license and notice files. Include them when redistributing the browser build.
- [manifest.json](manifest.json) records the npm tarball integrity and SHA-256 of every stored upstream file. Application-specific changes belong outside this directory.

## Copyright and attribution

Copyright (c) 2026 Ameyanagi and ReShiki contributors. This integration uses the [MIT option](licenses/LICENSE-MIT) for original ReShiki code. ReShiki also offers [Apache-2.0](licenses/LICENSE-APACHE). Third-party software, fonts and data retain their respective terms. Consult [LICENSE](licenses/LICENSE), [NOTICE](licenses/NOTICE) and [THIRD-PARTY-NOTICES.txt](licenses/THIRD-PARTY-NOTICES.txt).

Contains information from [nmrshiftdb2](https://nmrshiftdb.nmr.uni-koeln.de), available under the [nmrshiftdb2 Database License](https://github.com/Ameyanagi/ReShiki/blob/v0.18.0/licenses/nmrshiftdb2/DATABASE-LICENSE.txt). Database rights remain with the nmrshiftdb2 contributors. ReShiki provides the [machine-readable derivative index](https://raw.githubusercontent.com/Ameyanagi/ReShiki/v0.18.0/data/nmr/index.tsv), its [provenance](https://github.com/Ameyanagi/ReShiki/tree/v0.18.0/data/nmr) and [regeneration script](https://github.com/Ameyanagi/ReShiki/blob/v0.18.0/scripts/regenerate_nmr.py) for the 2026-03-15 export. Keep these references and the upstream credit with distributed predictions.

## Verify or refresh

From the repository root with Node.js 18 or later, check the stored artifacts without network access.

```sh
node tools/refresh-reshiki.mjs --check
```

To verify provenance or refresh, download the [pinned npm tarball](https://registry.npmjs.org/@ameyanagi/reshiki/-/reshiki-0.18.0.tgz) as `editor.tgz`. The refresh script checks the complete archive against the pinned SHA-512 before reading any entries. Only the listed files are copied, without executing upstream scripts.

```sh
node tools/refresh-reshiki.mjs --check editor.tgz
node tools/refresh-reshiki.mjs editor.tgz
node tools/refresh-reshiki.mjs --check editor.tgz
```

For a version update, review the release's license files, API, worker protocol and NMR sources. Update the version, `gitHead`, npm integrity and file list in [the refresh tool](../../tools/refresh-reshiki.mjs) from the matching registry version. Refresh and verify, then rebuild and smoke-test the editor and naming worker. The initial refresh used Node.js 24.24.0. Different zlib builds can emit different gzip bytes. Verification against the tarball compares the inflated WASM against the original binaries.
