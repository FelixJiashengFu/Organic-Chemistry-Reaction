// Shared by the bilingual app and the standalone playground. All comparisons
// are between displayed mappings, never between presumed reaction pathways.
function mappingInspector(root, { esc, download, probe, refocus, source, T = (s, params) => s.replace(/\{(\w+)\}/g, (_, k) => params[k]) }) {
  let mapping, reaction, choice, trial, trace = 0, expanded = false, simulate = false;
  const label = d => (d.isotope ? '[' + d.isotope + d.el + ']' : d.el) + d.map;
  const formula = s => esc(s).replace(/\[\d+[A-Za-z]+\]|\d+/g, value =>
    value.startsWith('[') ? value : '<sub>' + value + '</sub>');
  const varies = indices => indices.some(i => i !== indices[0]);
  const focusName = i => T('方案 {i}', { i: i + 1 });

  function isotopePanel(d) {
    trial = null;
    if (!d?.tracer) { simulate = false; return ''; }
    const mass = String(d.tracer).replace(/\d/g, n => '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(n)]) + d.el;
    const button = '<button type="button" class="rx-simulate" aria-expanded="' + simulate + '">' +
      esc(simulate ? T('收起标记模拟') : T('模拟 {isotope} 标记', { isotope: mass })) + '</button>';
    if (!simulate) return '<div class="rx-probe">' + button + '</div>';
    try { trial = probe(mapping, d.map, choice); }
    catch { return '<div class="rx-probe">' + button + ' ' + T('该位点暂时无法模拟。') + '</div>'; }
    const result = trial.center.mapping;
    const count = result.source === 'inferred' ? 1 + result.alternatives.length : 0;
    const summary = count ? T('标记后显示 {n} 个方案', { n: count }) : T('标记后未能确认映射');
    const assumption = T('假设 {atom} 按方案 {i} 进入产物 {p}。在两端加上 {isotope}，去掉编号后重新计算。', {
      atom: label(d), i: choice + 1, p: d.components[choice] + 1, isotope: mass,
    });
    return '<div class="rx-probe">' + button + '<div class="rx-trial" aria-live="polite"><b>' +
      esc(summary) + '</b><p>' + esc(assumption) + ' ' + T('模拟使用了假设的去向，不能作为独立证据。') +
      (result.truncated ? ' ' + T('还可能有其他得分相同的方案。') : '') + '</p>' +
      '<label>' + T('假设标记后的反应 SMILES') + '<textarea readonly spellcheck="false" rows="2">' +
      esc(trial.reaction) + '</textarea></label></div></div>';
  }

  function route(d) {
    if (!d) return '';
    const a = mapping.analysis;
    return '<div class="rx-routes" aria-live="polite">' + a.candidates.map((_, i) => {
      const product = d.components[i], destination = T('产物 {p} · 第 {n} 位', { p: product + 1, n: d.positions[i] + 1 });
      const content = '<span>' + esc(focusName(i)) + '</span><b>' + esc(label(d)) +
        ' → ' + formula(a.products[product]) + '</b><span>' + esc(destination) + '</span>';
      return a.candidates.length === 1 ? '<div class="rx-route">' + content + '</div>' :
        '<button type="button" class="rx-route" data-rx-candidate="' + i + '" aria-pressed="' +
        (i === choice) + '">' + content + '</button>';
    }).join('') + '</div>';
  }

  function scoreBreakdown(a) {
    const c = a.candidates[choice].cost;
    const terms = { broken: T('断键'), formed: T('成键'), order: T('键级变化'), hydrogen: T('附带氢数'),
      charge: T('形式电荷'), unpaired: T('未配对电子'), aromatic: T('芳香标记') };
    const method = a.method === 'ring_projection' ? T('环片段匹配') :
      a.method === 'chain_projection' ? T('碳链重排') : T('分支定界搜索');
    const rows = Object.keys(terms).filter(key => c[key]).map(key =>
      '<span>' + esc(terms[key]) + ' <b>' + c[key] + '</b></span>').join(' + ');
    return '<details class="rx-score"' + (expanded ? ' open' : '') + '><summary>' +
      esc(T('编辑代价 {n}', { n: c.total })) + ' · ' + esc(method) + '</summary>' +
      (rows ? '<div class="rx-terms">' + rows + ' = <b>' + c.total + '</b></div>' : '') +
      '<p>' + T('代价只用于比较结构配对，不是能量或概率。芳香写法可能计分，即使未报告净键级变化。') + '</p>' +
      (a.candidates.length > 1 ? '<p>' + esc(T('各方案中完全相同的键变化 {b} 项，原子状态变化 {a} 项。',
        { b: a.commonBonds.length, a: a.commonAtoms.length })) + '</p>' : '') + '</details>';
  }

  function siteList(title, maps) {
    if (!maps.length) return '';
    const buttons = maps.slice(0, 8).map(id => '<button type="button" class="rx-site" data-rx-site="' + id +
      '" aria-pressed="' + (trace === id) + '">' + esc(label(mapping.analysis.destinations[id - 1])) + '</button>');
    return '<div class="rx-sites"><span>' + esc(title) + '</span>' + buttons.join('') +
      (maps.length > 8 ? '<span>+' + (maps.length - 8) + '</span>' : '') + '</div>';
  }

  // Reveal the reaction separator in lengthy examples without moving the
  // caret or modifying what the user typed. Keep edits in progress alone.
  function revealSeparator(input) {
    if (!input || input.value.length < 500 || input.ownerDocument.activeElement === input) return;
    const index = input.value.indexOf('>');
    if (index > 0) input.scrollLeft = input.scrollWidth * index / input.value.length - input.clientWidth / 2;
  }
  function paint() {
    const host = root.querySelector('.rx-inspector');
    if (!host || !mapping?.analysis) return;
    const a = mapping.analysis, d = a.destinations[trace - 1];
    const sites = a.candidates.length === 1 ? '' :
      '<div class="rx-overlap">' + siteList(T('每个方案都涉及'), a.commonMaps) +
      siteList(T('部分方案涉及'), a.variableMaps) + '</div>';
    const options = a.destinations.map(row => '<option value="' + row.map + '"' + (row.map === trace ? ' selected' : '') +
      '>' + esc(label(row)) + (varies(row.right) ? ' · ' + T('去向不同') : '') + '</option>').join('');
    const jump = a.destinations.length > 256 ? '<label class="rx-jump">' + T('跳至编号') +
      '<input type="number" inputmode="numeric" class="rx-number" min="1" max="' + a.destinations.length +
      '" step="1" placeholder="1–' + a.destinations.length + '" value="' + (trace || '') + '"></label>' : '';
    if (jump && refocus) refocus(trace);
    host.innerHTML = (a.truncated ? '<p class="rx-limited">' + T('以下仅比较已列出的方案，其他同分方案可能不同。') + '</p>' : '') +
      sites + '<div class="rx-track"><label>' + T('追踪原子') + '<select class="rx-trace"><option value="0">' +
      T('选择编号') + '</option>' + options + '</select></label>' + jump + '<span class="rx-tip">' +
      (d ? T('紫圈标记所选原子') : T('也可以点选结构图中的原子')) + '</span></div>' +
      route(d) + isotopePanel(d) + '<div class="rx-tools">' + scoreBreakdown(a) +
      '<button type="button" class="rx-export">' + T('导出映射 JSON') + '</button></div>';
    for (const side of root.querySelectorAll('.rx-side')) {
      for (const atom of side.querySelectorAll('[data-map-hit]')) {
        atom.classList.toggle('rx-traced', +atom.dataset.mapHit === trace);
      }
      const mark = side.querySelector('.rx-traced');
      if (!mark) continue;
      const box = side.getBoundingClientRect(), point = mark.getBoundingClientRect();
      side.scrollLeft += point.left - box.left + (point.width - side.clientWidth) / 2;
      side.scrollTop += point.top - box.top + (point.height - side.clientHeight) / 2;
    }
  }

  function remember() {
    const details = root.querySelector('.rx-score');
    if (details) expanded = details.open;
  }
  function pick(map, focus) {
    if (map && !mapping?.analysis?.destinations[map - 1]) return;
    remember();
    trace = map;
    paint();
    if (focus) root.querySelector(focus)?.focus({ preventScroll: true });
  }
  function jumpTo(input) {
    if (input.reportValidity()) pick(input.valueAsNumber || 0, '.rx-number');
  }
  root.addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.target.matches('.rx-number')) {
      event.preventDefault();
      jumpTo(event.target);
    }
  });
  root.addEventListener('change', event => {
    if (event.target.matches('.rx-number')) jumpTo(event.target);
    if (event.target.matches('.rx-trace')) pick(+event.target.value, '.rx-trace');
  });
  root.addEventListener('click', event => {
    if (event.target.matches('.rx-trial textarea')) event.target.select();
    const button = event.target.closest('[data-rx-candidate], [data-rx-site], [data-map-hit], .rx-export, .rx-simulate');
    if (!button || !mapping?.analysis) return;
    const data = button.dataset;
    if (button.matches('.rx-simulate')) {
      simulate = !simulate;
      pick(trace, '.rx-simulate');
    } else if (data.mapHit != null) pick(+data.mapHit === trace ? 0 : +data.mapHit);
    else if (data.rxSite != null) pick(+data.rxSite, '[data-rx-site="' + data.rxSite + '"]');
    else if (data.rxCandidate != null) {
      const el = root.querySelector('.rx-choice select');
      el.value = data.rxCandidate;
      el.dispatchEvent(new Event('change', { bubbles: true }));
      root.querySelector('[data-rx-candidate="' + data.rxCandidate + '"]')?.focus({ preventScroll: true });
    } else {
      const snapshot = trial ? { ...mapping, analysis: { ...mapping.analysis, probe: trial } } : mapping;
      const report = { schema: 'ocg-mapping/1', reaction, selectedIndex: choice, tracedMap: trace || null, mapping: snapshot };
      download('atom-mapping.json', 'application/json', JSON.stringify(report, null, 2));
    }
  });

  return function update(raw, m, index) {
    if (!root.querySelector) return;
    if (mapping === m) remember();
    else {
      // When the alternatives disagree, start at a site whose product
      // actually changes. Otherwise leave the normal center in view.
      const destinations = m?.analysis?.destinations || [];
      trace = (destinations.find(d => varies(d.components)) || destinations.find(d => varies(d.right)) ||
        destinations.find(d => d.isotope != null && m.analysis.commonMaps.includes(d.map)))?.map || 0;
      expanded = simulate = false;
    }
    reaction = raw; mapping = m; choice = index;
    paint();
    if (m?.pairs.length > 256) {
      revealSeparator(source);
      revealSeparator(root.querySelector('.rx-mapped input'));
    }
  };
}
