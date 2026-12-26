// The same controller runs from file:// and inside the desktop app. No requests.
(function () {
  'use strict';
  const { createDeck, createQuestion, checkMove } = window.OCGPracticeModel;
  const key = 'ocg.practice.v1';
  const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const bond = (a, b) => [+a, +b].sort((x, y) => x - y).join('-');
  const isBond = id => id.includes('-');
  const symbol = order => ['', '–', '=', '≡'][order] || '–';
  const button = (act, label, cls = '', extra = '') =>
    `<button type="button" data-act="${act}" class="${cls}" ${extra}>${label}</button>`;
  const icons = {
    shuffle: '<path d="M3 6h2c6 0 7 12 14 12h2m-3-3 3 3-3 3M3 18h2c2 0 3.2-1.4 4.4-3M15 7.5c1-1 2.5-1.5 4-1.5h2m-3-3 3 3-3 3"/>',
    book: '<path d="M12 6C9 4 5 4 2 5v14c3-1 7-1 10 1 3-2 7-2 10-1V5c-3-1-7-1-10 1v14"/>',
    hint: '<path d="M9 17c0-3-4-4-4-8a7 7 0 1 1 14 0c0 4-4 5-4 8ZM10 21h4"/>',
    undo: '<path d="m8 4-5 5 5 5M3 9h11a6 6 0 0 1 0 12h-3"/>',
    arrow: '<path d="M4 19Q4 5 19 5m-4-3 5 3-4 5"/>',
    zoom: '<circle cx="10" cy="10" r="7"/><path d="m16 16 5 5M7 10h6m-3-3v6"/>',
    next: '<path d="M3 12h17m-6-6 6 6-6 6"/>',
    check: '<path d="m4 12 5 5L20 6"/>',
  };
  const icon = k => `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">${icons[k]}</svg>`;

  function mount(container, { lib, topics, lang = 'zh', topicId, frame, openTopic }) {
    const root = document.createElement('div');
    root.className = 'ocgp';
    container.replaceChildren(root);
    const deck = createDeck(lib, topics);
    const t = (zh, en) => lang === 'en' ? en : zh;
    if (!deck.length) throw new Error('No verified exercises');
    const groups = [...new Set(deck.map(e => e.topic))];
    const local = topic => lang === 'en' && topic.en?.spec ? topic.en : topic;
    let records = {}, persistent = true, saved;
    try {
      saved = JSON.parse(localStorage.getItem(key) || '{}');
      for (const { id } of deck) {
        if (['done', 'review'].includes(saved?.records?.[id])) records[id] = saved.records[id];
      }
    } catch { persistent = false; }
    const needsReview = e => records[e.id] === 'review';
    const mastered = e => records[e.id] === 'done';
    let q, placed, source, partner, message, helped, revealed, finished, hint, showProduct;
    let zoom = false, review = false, confirmClear = false, spotlight = null;
    function save() {
      try {
        localStorage.setItem(key, JSON.stringify({ current: q.id, records }));
        persistent = true;
      } catch { persistent = false; }
    }
    function load(entry) {
      q = createQuestion(lib, deck.find(e => e.id === entry.id));
      placed = [];
      source = partner = message = hint = spotlight = null;
      helped = revealed = finished = showProduct = confirmClear = false;
      save();
      render();
    }
    const name = id => id.split('-').map(a => q.atoms[a].label).join('–');
    const spec = () => local(q.topic).spec;
    const moveText = m => name(m.from) + ' → ' + name(m.to);
    const remaining = () => checkMove(q, placed).remaining;
    function markReview() {
      helped = true;
      records[q.id] = 'review';
      save();
    }
    function fail(code, id) {
      markReview();
      message = { code, id };
      hint = partner = null;
    }
    function choose(id) {
      if (finished) return;
      hint = message = null;
      if (!source) {
        if (!remaining().some(m => m.from === id)) {
          const a = q.atoms[id];
          if (placed.some(m => m.from === id)) return fail('used', id);
          if (a && !(q.single ? a.unpaired : a.pairs)) return fail('empty', id);
          return fail('donor', id);
        }
        source = id;
        return;
      }
      if (id === source) { source = partner = null; return; }
      let to = id;
      if (partner) {
        if (!source.split('-').includes(id)) return;
        to = bond(id, partner);
      } else if (!isBond(source) && !isBond(id)) {
        to = bond(source, id);
      } else if (isBond(source) && !isBond(id) && !source.split('-').includes(id)) {
        // Never guess which end migrates, even for an intermolecular bond.
        partner = id;
        return;
      }
      const move = { from: source, to };
      const result = checkMove(q, placed, move);
      if (!result.ok) {
        if (placed.some(m => m.from === source && m.to === to)) return fail('duplicate', to);
        if (!source.split('-').some(a => to.split('-').includes(a))) return fail('disjoint', to);
        return fail(isBond(to) ? 'bond' : 'end', to);
      }
      placed.push(move);
      source = partner = null;
      finished = result.complete;
      if (finished) {
        showProduct = true;
        records[q.id] = helped ? 'review' : 'done';
        save();
      } else message = { code: 'good' };
    }
    function giveHint() {
      markReview();
      message = null;
      const m = remaining().find(m => !source || m.from === source);
      if (partner && !remaining().some(x => x.from === source && x.to.split('-').includes(partner))) partner = null;
      const target = partner ? remaining().find(x => x.from === source && x.to.split('-').includes(partner)) : m;
      hint = !source ? m.from : target.to.split('-').find(n => !(partner ? [partner] : source.split('-')).includes(n)) || target.to;
    }
    function feedback() {
      if (hint) return t('提示 · 试试 ', 'Hint · Try ') + name(hint) + (source ? '' :
        isBond(hint) ? t('，从键的中点出发。', '. Start at the bond midpoint.') :
        q.single ? t(' 的单电子。', ' and its unpaired electron.') : t(' 的孤对电子。', ' and its lone pair.'));
      if (!message) return '';
      const n = message.id && name(message.id);
      switch (message.code) {
        case 'good': return t('这根箭头对了。继续补齐同一步的电子移动。', 'Arrow accepted. Complete the other moves in this step.');
        case 'empty': return q.single
          ? t(n + ' 没有未成对电子。也可以从成键电子出发。', n + ' has no unpaired electron. Try a bonding electron.')
          : t(n + ' 没有可用的孤对电子。试着从相邻键的中点出发。', n + ' has no available lone pair. Try the middle of a bond.');
        case 'used': return t(n + ' 在这一步已给出所需电子。换一个起点。', n + ' has already supplied its electrons for this step.');
        case 'donor': return t('这一步没有从 ' + n + ' 出发的箭头。对照目标帧，找失去电子的位置。', 'No arrow starts at ' + n + ' here. Compare the target and look for electron loss.');
        case 'duplicate': return t('这根箭头已画过。检查另一端的电子去向。', 'That arrow is already drawn. Check the other endpoint.');
        case 'disjoint': return t('新键要保留起点中的一个原子。', 'The new bond must share an atom with the source.');
        case 'bond': return t('这样会增加 ' + n + ' 的键级，与本题剩余变化不符。再选去向。', 'That would raise the bond order of ' + n + '. It does not fit the remaining changes.');
        case 'end': return t('这样会让电子留在 ' + n + ' 上。检查另一端，或选新成键的原子。', 'That would leave electrons on ' + n + '. Try the other end or a new bonding partner.');
      }
    }

    function figure(product) {
      const sc = q.draw(spotlight == null ? placed : [placed[spotlight]], product, spec());
      const active = !product && !finished;
      const label = product ? t('目标结构', 'Target structure') : t('当前结构', 'Current structure');
      let svg = sc.svg.replace('role="img"', `aria-label="${label}" role="img"`);
      if (active) {
        const hit = (id, p, radius) => {
          const enabled = !partner || source.split('-').includes(id);
          const mark = id === source || id === partner ? 'chosen' : id === hint ? 'suggest' : '';
          return `<circle class="op-hit ${mark}" cx="${p.x}" cy="${p.y}" r="${radius}" data-site="${id}" ${enabled ? 'data-pick="' + id + '"' : ''}><title>${name(id)}</title></circle>`;
        };
        const points = Object.fromEntries(Object.entries(q.atoms).map(([id, a]) => [id, sc.resolve(a.ref).A]));
        const hits = Object.keys(q.bonds).map(id => {
          const [a, b] = id.split('-').map(n => points[n]);
          return hit(id, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, 8);
        }).concat(Object.entries(points).map(([id, a]) => hit(id, a, 10)));
        svg = svg.replace('</svg>', hits.join('') + '</svg>');
      }
      return `<div class="op-scroll${zoom ? ' op-large' : ''}"><div class="op-mol" style="--mol-width:${Math.round(sc.width * (zoom ? 2.8 : 1.95))}px">${svg}</div></div>`;
    }
    function controls() {
      const current = deck.filter(e => e.topic === q.topic);
      const wrong = deck.filter(needsReview).length;
      const count = deck.filter(mastered).length;
      const steps = current.map((e, i) => button('jump', i + 1, e.id === q.id ? 'active' : needsReview(e) ? 'missed' : mastered(e) ? 'passed' : '',
        `data-id="${e.id}" aria-label="${t('第 ', 'Step ')}${i+1}${needsReview(e) ? t('，待复习', ', review') : mastered(e) ? t('，已掌握', ', mastered') : ''}" ${e.id === q.id ? 'aria-current="step"' : ''}`)).join('');
      return `<div class="op-tools">
        <select data-select="topic" aria-label="${t('选择专题', 'Choose topic')}">${groups.map(g =>
          `<option value="${g.id}" ${g === q.topic ? 'selected' : ''}>${esc(local(g).short)}</option>`).join('')}</select>
        <div class="op-steps"><span>${t('步骤', 'Step')}</span>${steps}</div>
        <div class="op-modes">
          ${button('shuffle', icon('shuffle') + t('随机一题', 'Shuffle'))}
          ${button('review', icon('book') + (review ? t('退出复习', 'Exit review') : t('错题本', 'Review')) + ' · ' + wrong, review ? 'active' : '', !wrong && !review ? 'disabled' : '')}
        </div>
      </div>
      <div class="op-progress"><span>${t('独立完成', 'Unassisted')} <b>${count} / ${deck.length}</b></span><progress max="${deck.length}" value="${count}" aria-label="${t('独立完成', 'Unassisted')}"></progress>
        ${button('clear', confirmClear ? t('确认清空记录', 'Confirm reset') : t('重置进度', 'Reset progress'), 'op-link')}
        ${confirmClear ? button('cancel', t('取消', 'Cancel'), 'op-link') : ''}</div>`;
    }
    function choices() {
      const pick = id => {
        const text = isBond(id) ? name(id).replace('–', symbol(q.bonds[id])) : name(id);
        return `<button type="button" data-pick="${id}" class="op-pick ${id === hint ? 'suggest' : ''}">${text}</button>`;
      };
      const atoms = partner ? source.split('-') : Object.keys(q.atoms).filter(id => id !== source);
      const bonds = partner ? [] : Object.keys(q.bonds).filter(id => id !== source);
      return `<div class="op-options">
        <div class="op-key">${partner ? t('保留哪一端', 'Endpoint to retain') : t('原子', 'Atoms')}</div>
        <div class="op-keys">${atoms.map(pick).join('')}</div>
        ${bonds.length ? '<div class="op-key">' + t('化学键', 'Bonds') + '</div><div class="op-keys">' + bonds.map(pick).join('') + '</div>' : ''}
      </div>`;
    }
    function prompt() {
      const total = q.moves.length;
      const title = partner ? t('哪一端与 ' + name(partner) + ' 成键？', 'Which end bonds to ' + name(partner) + '?') :
        source ? t('电子移到哪里？', 'Where do the electrons go?') : t('电子从哪里出发？', 'Where do the electrons start?');
      const guide = partner ? t('从原键的两个原子中选一个。', 'Choose one end of the original bond.') :
        !source ? (q.single ? t('选带单电子的原子，或点一根键的中点。', 'Pick a radical atom or the middle of a bond.') :
          t('点图上带孤对电子的原子或一根键的中点，也可用下方按钮。', 'Select a lone-pair donor or a bond midpoint on the drawing or below.')) :
        isBond(source) ? t('点原键的一端让电子留在那里，或点其他原子指定成键对象。', 'Pick an end to keep the electrons, or another atom to form a bond.') :
        t('点接受电子的原子，或选要增强的键。', 'Choose the bonding partner or a bond to strengthen.');
      return `<div class="op-meter"><b>${t('弯箭头', 'Arrow')} ${placed.length + 1} / ${total}</b>
        <div>${q.moves.map((_, i) => '<i class="' + (i < placed.length ? 'done' : i === placed.length ? 'now' : '') + '"></i>').join('')}</div></div>
        <h2>${title}</h2>
        ${source ? '<div class="op-source">' + name(source) + ' → ' + (partner ? '?–' + name(partner) : '?') + '</div>' : ''}
        <p>${guide}</p>${choices()}
        <div class="op-feedback ${hint ? 'advice' : message?.code === 'good' ? 'good' : ''}" role="status">${feedback()}</div>
        <div class="op-aids">${button('hint', icon('hint') + t('提示', 'Hint'))}${button('reveal', t('查看答案', 'Show answer'), 'op-link')}</div>`;
    }

    function answer() {
      const frame = spec().frames[q.index];
      const alternate = checkMove(q, placed).alternate;
      const caption = esc(frame.caption || '').replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/`([^`]+)`/g, '<code>$1</code>');
      const heading = revealed ? t('参考答案', 'Reference answer') : alternate ? t('电子账吻合', 'Matching electron balance') : t('这一步完成了', 'Step complete');
      const again = review && deck.every(e => !needsReview(e));
      return `<div class="op-solved">${icon(revealed ? 'book' : 'check')}${heading}</div>
        <h2>${esc(frame.title)}</h2>
        ${alternate ? '<p class="op-note">' + t('你的配对通过了电子账核验。下面是专题参考路径，电子账相同不能证明两条路径同样合理。', 'Your pairing passes the electron checks. The reference path below can differ in chemical plausibility.') + '</p><p>' + q.moves.map(moveText).join(' · ') + '</p>' : ''}
        <p>${caption}</p>
        ${helped ? '<p class="op-note">' + t('已加入错题本。独立重做一次即可移出。', 'Added to review. Solve it unassisted to clear it.') + '</p>' : ''}
        ${again ? '<p>' + t('错题已全部完成。', 'Review complete.') + '</p>' : ''}
        <div class="op-aids">${button('retry', t('再练一次', 'Retry'))}
          ${button('next', (again ? t('继续练习', 'Continue') : t('下一题', 'Next')) + icon('next'), 'primary')}</div>
        ${openTopic ? button('topic', icon('book') + t('阅读完整专题', 'Read full topic'), 'op-link') : ''}`;
    }
    function ledger() {
      const atoms = Object.entries(q.atoms).flatMap(([id, a]) => {
        const b = q.after.atoms[id], sign = n => n > 0 ? '+' + n : String(n);
        return b && a.charge !== b.charge ? [a.label + ' ' + sign(a.charge) + ' → ' + sign(b.charge)] : [];
      });
      const keys = new Set([...Object.keys(q.bonds), ...Object.keys(q.after.bonds)]);
      const changes = [...keys].flatMap(id => {
        if (!id.split('-').every(n => q.atoms[n] && q.after.atoms[n])) return [];
        const before = q.bonds[id] || 0, after = q.after.bonds[id] || 0;
        return before !== after ? [name(id) + ' ' + before + ' → ' + after] : [];
      });
      const line = (title, list) => list.length ? `<div><b>${title}</b> ${list.map(item => '<span>' + item + '</span>').join('')}</div>` : '';
      return `<div class="op-ledger">${line(t('键级', 'Bond order'), changes)}${line(t('形式电荷', 'Charge'), atoms)}</div>`;
    }
    function arrowDetail({ from, to }) {
      const count = q.single ? '1 e⁻' : '2 e⁻';
      const donor = isBond(from) ? t(name(from) + ' 键', 'the ' + name(from) + ' bond') :
        q.single ? t(name(from) + ' 的单电子', 'the radical on ' + name(from)) :
          t(name(from) + ' 的孤对', 'a lone pair on ' + name(from));
      const target = !isBond(to)
        ? t('留在 ' + name(to) + ' 上', 'stay on ' + name(to))
        : q.bonds[to] ? t('使 ' + name(to) + ' 的键级增加', 'increase the bond order of ' + name(to))
          : t('参与形成 ' + name(to) + ' 键', 'contribute to the ' + name(to) + ' bond');
      return t(count + ' 来自' + donor + '，' + target + '。', count + ' from ' + donor + ' → ' + target + '.');
    }
    function canvas() {
      const next = spec().frames[q.index + 1];
      const extras = ['enter','exit','hidden'].some(k => next[k]?.length || spec().frames[q.index][k]?.length);
      const undo = source ? t('取消选择', 'Cancel') : t('撤销', 'Undo');
      return `<div class="op-sheet">
        <div class="op-line"><b>${t('第 ' + (q.index + 1) + ' → ' + (q.index + 2) + ' 帧', 'Frame ' + (q.index + 1) + ' → ' + (q.index + 2))}</b>
          <span class="op-kind">${icon('arrow')}${q.single ? t('鱼钩箭头 · 1 e⁻', 'Fishhook · 1 e⁻') : t('电子对 · 2 e⁻', 'Pair · 2 e⁻')}</span>
          ${button('zoom', icon('zoom') + (zoom ? t('还原', 'Fit') : t('放大', 'Zoom')), 'op-link', 'aria-pressed="' + zoom + '"')}</div>
        ${figure(false)}
        <div class="op-line op-log">
          ${finished ? button('all', t('全部箭头', 'All arrows'), 'op-link', 'aria-pressed="' + (spotlight == null) + '"') : ''}
          ${placed.length ? placed.map((m, i) => finished
            ? button('isolate', moveText(m), 'op-flow', 'data-index="' + i + '" aria-pressed="' + (spotlight === i) + '"')
            : '<span class="op-flow">' + moveText(m) + '</span>').join('') :
          '<span>' + t('图中数字为原子编号。箭头可按任意顺序补齐。', 'Numbers identify atoms. Add arrows in any order.') + '</span>'}
          ${!finished ? button('undo', icon('undo') + undo, 'op-link', !placed.length && !source ? 'disabled' : '') : ''}
        </div>
        ${finished ? '<p class="op-explain" aria-live="polite">' + (spotlight == null && placed.length > 1 ?
          t('点选上方任一根箭头，单独查看它在这一步的作用。', 'Choose an arrow above to isolate its contribution to this step.') :
          arrowDetail(placed[spotlight ?? 0])) + '</p>' : ''}
        <div class="op-target">
          ${button('product', (showProduct ? '− ' : '+ ') + t('对照目标帧', 'Compare target'), 'op-link', 'aria-expanded="' + showProduct + '"')}
          ${showProduct ? figure(true) + (finished ? ledger() : '') + (extras ? '<p>' + t('有物种进场、离场或省略。变化表只比较两帧共同显示的编号原子。', 'Some species enter, leave or are hidden. Changes compare only atoms numbered in both drawings.') + '</p>' : '') : ''}
        </div></div>`;
    }
    function render() {
      const active = document.activeElement;
      const wasButton = root.contains(active) && active.tagName === 'BUTTON';
      const previousScroll = [...root.querySelectorAll('.op-scroll')].map(s => s.scrollLeft);
      root.lang = t('zh-CN', 'en');
      root.innerHTML = `${controls()}
        <div class="op-layout">${canvas()}<div class="op-panel" aria-live="polite">${finished ? answer() : prompt()}</div></div>
        <div class="op-foot"><span>${t('核验范围为键级和电子去向，不判定立体构型或真实反应路径。', 'Checks cover bond order and electron flow. Stereochemistry and real pathways require separate evidence.')}</span>
        <span>${persistent ? t('进度仅保存在本机浏览器', 'Progress stays in this browser') : t('浏览器存储不可用，进度仅保留到关闭页面', 'Storage unavailable. Progress lasts for this session.')}</span></div>`;
      root.querySelectorAll('.op-scroll').forEach((el, i) => { el.scrollLeft = previousScroll[i] || 0; });
      if (wasButton) {
        const d = active.dataset;
        const focus = d.index != null ? root.querySelector('[data-index="' + d.index + '"]') :
          d.pick ? root.querySelector(finished ? '[data-act="next"]' : 'button[data-pick]') :
          root.querySelector(d.id ? '[data-id="' + d.id + '"]' : '[data-act="' + d.act + '"]');
        (focus || root.querySelector('button[data-pick]'))?.focus({ preventScroll: true });
      }
    }

    function nextEntry() {
      const i = deck.findIndex(e => e.id === q.id);
      const order = [...deck.slice(i + 1), ...deck.slice(0, i + 1)];
      if (review) {
        const pending = order.find(needsReview);
        if (pending) return pending;
        review = false;
      }
      return order.find(e => !mastered(e) && e.id !== q.id) || order[0];
    }
    function topicEntry(id, number) {
      const steps = deck.filter(e => e.topic.id === id);
      if (!number) return steps[0];
      // When reading a product frame there is no outgoing arrow. Practise
      // the last step leading to it instead. Skip conformation-only frames.
      return steps.find(e => e.index + 1 >= number) || steps.at(-1);
    }
    function selectTopic(id, number) {
      const entry = topicEntry(id, number);
      if (!entry) return;
      review = false;
      load(entry);
    }
    root.addEventListener('change', e => {
      if (e.target.matches('[data-select="topic"]')) selectTopic(e.target.value);
    });
    root.addEventListener('click', e => {
      const el = e.target.closest('[data-pick],[data-act]');
      if (!el || el.disabled) return;
      const { pick, act, id } = el.dataset;
      if (act !== 'clear') confirmClear = false;
      if (pick) choose(pick);
      else switch (act) {
        case 'clear':
          if (!confirmClear) { confirmClear = true; break; }
          records = {}; review = false; return load(q);
        case 'cancel': break;
        case 'isolate': spotlight = Number(el.dataset.index); break;
        case 'all': spotlight = null; break;
        case 'product': showProduct = !showProduct; break;
        case 'zoom': zoom = !zoom; break;
        case 'topic': return openTopic(q.topic.id, q.index);
        case 'jump': review = false; return load(deck.find(e => e.id === id));
        case 'shuffle': {
          review = false;
          const pool = deck.filter(e => e.id !== q.id);
          return load(pool[Math.floor(Math.random() * pool.length)] || deck[0]);
        }
        case 'review':
          review = !review;
          if (review) return load(deck.find(needsReview));
          break;
        case 'retry': return load(q);
        case 'next': return load(nextEntry());
        case 'undo':
          if (partner) partner = null;
          else if (source) source = null;
          else placed.pop();
          hint = message = null;
          break;
        case 'hint': giveHint(); break;
        case 'reveal':
          markReview();
          revealed = finished = showProduct = true;
          placed = q.moves.slice();
          source = partner = null;
          break;
      }
      render();
    });
    function hover(e, on) {
      const id = e.target.closest('[data-pick]')?.dataset.pick;
      if (!id) return;
      root.querySelectorAll('[data-pick="' + id + '"]').forEach(el => el.classList.toggle('hot', on));
    }
    for (const type of ['mouseover', 'focusin', 'mouseout', 'focusout']) {
      root.addEventListener(type, e => hover(e, type === 'mouseover' || type === 'focusin'));
    }
    load(topicEntry(topicId, frame) || deck.find(e => e.id === saved?.current) ||
      deck.find(e => e.topic.id === 'sn2-azide-inversion') || deck[0]);
    return { selectTopic, setLang(value) { if (lang !== value) { lang = value; render(); } } };
  }
  window.OCGPractice = { mount };
})();
