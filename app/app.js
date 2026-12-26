// Organic Chemistry Graph — 独立 App 的界面逻辑。引擎函数来自上面内联的 core/（OCGLib），数据来自 #ocg-data。
// 界面文字以中文为原文，英文在 app/i18n.js：T('中文') 按当前语言取文字；引擎给出的核验信息保持中文。
(function () {
  'use strict';
  const L = window.OCGLib;
  const O = window.OCGOnline;
  const I18 = window.OCGI18N;
  const T = I18.T;
  const N = s => s; // 只登记、显示时才 T() 的文字
  const DATA = JSON.parse(document.getElementById('ocg-data').textContent);
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const MAC = document.documentElement.classList.contains('mac');
  const bridge = MAC && window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.ocg;
  const IS_APPLE = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  const I = DATA.icons;
  const main = $('#main');

  // ── 语言 ──
  // macOS 由外壳决定（跟随系统或菜单里的选择）并注入；网页版记在 localStorage，默认跟随浏览器
  let langPref = 'auto';
  if (MAC && window.__OCG_LANG__) { langPref = window.__OCG_LANG_PREF__ || 'auto'; I18.set(window.__OCG_LANG__); }
  else {
    try { langPref = localStorage.getItem('ocg.lang') || 'auto'; } catch (e) { /* 本地存储不可用 */ }
    I18.set(I18.resolve(langPref, navigator.language));
  }
  const isEN = () => I18.lang === 'en';
  const SEP = () => (isEN() ? ', ' : '、');
  const tx = (o, k) => (isEN() && o.en && o.en[k] != null ? o.en[k] : o[k]); // 数据里带英文版的字段
  const gname = g => (isEN() && g.en) || g.zh;
  const appName = () => isEN() ? 'Organic Chemistry Graph' : 'Organic Chemistry Graph · ' + T('有机化学图解');
  function applyLang() {
    document.documentElement.lang = isEN() ? 'en' : 'zh-CN';
    O.setLang(I18.lang);
    I18.applyDOM(document.body);
    const b = $('#lang-btn');
    b.textContent = isEN() ? I18.NAMES.zh : 'EN';
    b.title = isEN() ? I18.SWITCH_TO.zh : I18.SWITCH_TO.en;
    b.setAttribute('aria-label', b.title);
  }
  applyLang();

  if (!IS_APPLE) {
    $$('.mod-k').forEach(k => { k.textContent = 'Ctrl K'; });
    $$('.mod-enter').forEach(k => { k.textContent = 'Ctrl ↩'; });
  }

  // ── 小工具 ──
  function toast(msg, kind) {
    const t = document.createElement('div');
    t.className = 'toast' + (kind === 'bad' ? ' bad' : '');
    t.innerHTML = (kind === 'bad' ? '' : I.check) + '<span>' + esc(msg) + '</span>';
    $('#toasts').appendChild(t);
    setTimeout(() => { t.style.transition = 'opacity .3s'; t.style.opacity = '0'; }, 2200);
    setTimeout(() => t.remove(), 2600);
  }
  function download(name, mime, text) {
    const url = URL.createObjectURL(new Blob([text], { type: mime }));
    const a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    if (!bridge) toast(T('已下载 {name}', { name }));
  }
  async function copy(text, what) {
    try { await navigator.clipboard.writeText(text); }
    catch (e) {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch (e2) { /* 剪贴板不可用 */ }
      ta.remove();
    }
    toast(what ? T('已拷贝 {what}', { what }) : T('已拷贝'));
  }
  function openExternal(url) {
    if (bridge) bridge.postMessage({ type: 'open', url });
    else window.open(url, '_blank', 'noopener');
  }
  const safeName = s => (String(s || 'mechanism').replace(/[^\w一-鿿.-]+/g, '-').replace(/^-+|-+$/g, '') || 'mechanism');
  function errMsg(e) { return (e && e.message) || String(e); }

  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('a[href^="http"]');
    if (a) { e.preventDefault(); openExternal(a.href); return; }
    const c = e.target.closest && e.target.closest('[data-copy]');
    if (c) { const code = c.parentElement.querySelector('code'); if (code) copy(code.textContent, T('命令')); return; }
    const cmd = e.target.closest && e.target.closest('[data-cmd="palette"]');
    if (cmd) openPalette();
  });

  // ── 路由 ──
  const TITLES = {
    home: () => [T('概览'), ''],
    library: () => [T('机理专题'), T('{n} 个专题', { n: DATA.topics.length })],
    practice: () => [T('推电子练习'), ''],
    topic: () => [T('专题'), ''],
    molecule: () => [T('分子工作台'), T('SMILES · 电子账 · 描述符')],
    reaction: () => [T('反应与对比'), T('守恒 · 相似度')],
    studio: () => [T('机理工作室'), T('核验 · 导出')],
    settings: () => [T('联网与模型'), T('默认离线 · 手动开启')],
    about: () => [T('关于与许可'), 'v' + DATA.version],
  };
  const onShow = {};
  let current = null, relanging = false;
  function go(h) { if (location.hash.slice(1) === h) route(); else location.hash = h; }
  function route() {
    let h = location.hash.slice(1);
    try { h = decodeURIComponent(h); } catch (e) { /* 保持原样 */ }
    const i = h.indexOf('/');
    let view = i < 0 ? h : h.slice(0, i);
    const arg = i < 0 ? '' : h.slice(i + 1);
    if (!Object.prototype.hasOwnProperty.call(TITLES, view)) view = 'home';
    const changed = view !== current;
    current = view;
    $$('.view').forEach(v => v.classList.toggle('on', v.id === 'view-' + view));
    const navView = view === 'topic' ? 'library' : view;
    $$('.nav a').forEach(a => { a.classList.toggle('on', a.dataset.view === navView); if (a.dataset.view === navView) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    const side = $('.side'), tab = $('.nav a.on');
    if (tab && side.scrollWidth > side.clientWidth) {
      const x = tab.getBoundingClientRect().left - side.getBoundingClientRect().left;
      if (x < 0 || x + tab.offsetWidth > side.clientWidth) side.scrollLeft += x - (side.clientWidth - tab.offsetWidth) / 2;
    }
    const title = TITLES[view]();
    $('#tb-title').textContent = title[0];
    $('#tb-sub').textContent = title[1];
    if (changed) main.scrollTop = 0;
    document.title = (view === 'home' ? '' : title[0] + ' · ') + appName();
    if (onShow[view]) onShow[view](arg);
  }
  window.addEventListener('hashchange', route);
  main.addEventListener('scroll', () => $('#titlebar').classList.toggle('scrolled', main.scrollTop > 4), { passive: true });

  // ── 专题数据与卡片 ──
  const CATS = DATA.cats;
  const catName = c => (isEN() ? DATA.catsEn : CATS)[c];
  const byId = Object.fromEntries(DATA.topics.map(t => [t.id, t]));
  $('#nav-count').textContent = DATA.topics.length;
  function card(t) {
    const badges = '<span class="badge ok">' + I.check + esc(T('核验 {n}', { n: t.checks })) + '</span>' +
      (t.cdxml ? '<span class="badge neutral">.cdxml</span>' : '') +
      (t.spec ? '<span class="badge neutral">' + T('规格') + '</span>' : '');
    return '<a class="tcard" href="#topic/' + esc(t.id) + '" data-id="' + esc(t.id) + '">' +
      '<div class="cover"><span class="cat">' + esc(catName(t.cat)) + '</span>' + tx(t, 'cover') + '</div>' +
      '<div class="body"><span class="tag">' + esc(tx(t, 'kind')) + '</span><h3>' + esc(tx(t, 'title')) + '</h3><p>' + esc(tx(t, 'subtitle')) + '</p><div class="meta">' + badges + '</div></div></a>';
  }

  // ── 概览 ──
  const totalChecks = DATA.topics.reduce((n, t) => n + t.checks.split(/\s*·\s*/).reduce((m, p) => m + (+p.split('/')[0] || 0), 0), 0);
  function renderHome() {
    $('#stats').innerHTML = [
      [DATA.topics.length, T('核验专题')],
      [totalChecks, T('结构与弯箭头核验')],
      [24, T('本地工具')],
      [0, T('网络请求')],
    ].map((s, i) => '<div class="stat"' + (i === 3 ? ' id="stat-net"' : '') + '><b>' + s[0] + '<small></small></b><span>' + s[1] + '</span></div>').join('');
    $('#featured').innerHTML = DATA.featured.map(id => card(byId[id])).join('');
  }
  renderHome();
  $('#quick').addEventListener('submit', e => {
    e.preventDefault();
    $('#m-smi').value = $('#quick-smi').value.trim();
    $('#m-hl').value = '';
    go('molecule');
  });

  let stage = null;
  function buildStage() {
    const t = byId[DATA.stageTopic], spec = t && tx(t, 'spec'), at = stage ? stage.i : 0;
    if (!spec) return;
    if (stage) clearInterval(stage.timer);
    let rep;
    try { rep = L.verifyMechanism(spec); } catch (e) { return; }
    const frames = rep.frames.filter(f => f.svg && !f.error);
    if (!frames.length) return;
    $('#stage-tag').textContent = T('{name} · {n} 帧 · 核验 {passed}/{total}', { name: tx(t, 'short'), n: frames.length, passed: rep.summary.passed, total: rep.summary.total });
    $('#stage-fig').innerHTML = frames.map(f => '<div>' + f.svg + '</div>').join('');
    $('#stage-dots').innerHTML = frames.map((_, i) => '<button type="button" aria-label="' + esc(T('第 {n} 帧', { n: i + 1 })) + '"></button>').join('');
    stage = { frames, caps: spec.frames.map(f => f.caption || ''), i: -1, timer: null };
    $$('#stage-dots button').forEach((b, i) => b.addEventListener('click', () => { showStage(i); restartStage(); }));
    $('#stage').style.cursor = 'pointer';
    showStage(at); restartStage();
  }
  $('#stage').addEventListener('click', e => { if (stage && !e.target.closest('button')) go('topic/' + DATA.stageTopic); });
  function showStage(i) {
    if (!stage) return;
    stage.i = (i + stage.frames.length) % stage.frames.length;
    $$('#stage-fig > div').forEach((d, k) => d.classList.toggle('on', k === stage.i));
    $$('#stage-dots button').forEach((d, k) => d.classList.toggle('on', k === stage.i));
    $('#stage-title').textContent = (stage.i + 1) + '. ' + stage.frames[stage.i].title;
    $('#stage-cap').textContent = stage.caps[stage.i];
  }
  function restartStage() {
    if (!stage) return;
    clearInterval(stage.timer);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    stage.timer = setInterval(() => { if (current === 'home' && !document.hidden) showStage(stage.i + 1); }, 4200);
  }

  // ── 专题库 ──
  let libCat = 'all';
  function renderLib() {
    $('#lib-cats').innerHTML = [['all', T('全部')]].concat(Object.keys(CATS).map(c => [c, catName(c)])).map(c => '<button type="button" class="chip' + (c[0] === libCat ? ' on' : '') + '" data-cat="' + c[0] + '">' + esc(c[1]) + '</button>').join('');
    $('#lib-cards').innerHTML = DATA.topics.map(card).join('');
    filterLib();
  }
  // 搜索同时认中英文，不看界面语言
  const enText = t => (t.en ? [t.en.title, t.en.short, t.en.subtitle, t.en.kind].join(' ') : '');
  function filterLib() {
    const q = $('#lib-q').value.trim().toLowerCase();
    let n = 0;
    $$('#lib-cards .tcard').forEach(el => {
      const t = byId[el.dataset.id];
      const hay = (t.title + ' ' + t.subtitle + ' ' + t.kind + ' ' + t.keywords + ' ' + CATS[t.cat] + ' ' + enText(t) + ' ' + DATA.catsEn[t.cat]).toLowerCase();
      const ok = (libCat === 'all' || t.cat === libCat) && (!q || q.split(/\s+/).every(w => hay.includes(w)));
      el.hidden = !ok; if (ok) n++;
    });
    $('#lib-empty').hidden = n > 0;
  }
  renderLib();
  $('#lib-q').addEventListener('input', filterLib);
  $('#lib-cats').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    libCat = b.dataset.cat;
    $$('#lib-cats .chip').forEach(c => c.classList.toggle('on', c === b));
    filterLib();
  });

  // ── 推电子练习：首次打开才建立题库，离开视图和切换语言都保留答题状态 ──
  let practice = null;
  onShow.practice = arg => {
    if (relanging) return;
    const [id, step] = arg.split('/');
    const topicId = byId[id]?.practice ? id : undefined;
    const frame = /^s\d+$/.test(step) ? Number(step.slice(1)) : undefined;
    if (!practice) {
      practice = window.OCGPractice.mount($('#practice-host'), {
        lib: L, topics: DATA.topics, lang: I18.lang, topicId, frame,
        openTopic: (id, i) => go('topic/' + id + '/s' + (i + 1)),
      });
    } else if (topicId) practice.selectTopic(topicId, frame);
  };

  // ── 专题阅读 ──
  let reading = null, targetFrame = null;
  function seekFrame(doc) {
    if (!doc || targetFrame == null) return;
    const pill = doc.querySelectorAll('.pills button')[targetFrame];
    if (!pill) return;
    targetFrame = null;
    pill.click();
    doc.querySelector('.bar')?.scrollIntoView({ block: 'start' });
  }
  onShow.topic = arg => {
    const [id, step] = arg.split('/');
    const t = Object.hasOwn(byId, id) && byId[id];
    if (!t) { go('library'); return; }
    $('#tb-title').textContent = tx(t, 'short');
    $('#tb-sub').textContent = tx(t, 'kind');
    document.title = tx(t, 'short') + ' · ' + appName();
    $('#rd-title').textContent = tx(t, 'title');
    $('#rd-meta').textContent = T('{sub} · 核验 {checks}', { sub: tx(t, 'subtitle'), checks: t.checks });
    if (relanging) return;
    targetFrame = /^s\d+$/.test(step) ? Number(step.slice(1)) - 1 : null;
    if (reading === id) { seekFrame($('#rd-frame').contentDocument); return; }
    reading = id;
    $('#rd-practice').hidden = !t.practice;
    $('#rd-cdxml').hidden = !t.cdxml;
    $('#rd-studio').hidden = !t.spec;
    $('#rd-frame').srcdoc = t.html;
  };
  $('#rd-frame').addEventListener('load', () => {
    let doc;
    try { doc = $('#rd-frame').contentDocument; } catch (e) { return; }
    if (!doc) return;
    seekFrame(doc);
    doc.addEventListener('click', e => {
      const a = e.target.closest && e.target.closest('a[href]');
      if (!a) return;
      const href = a.getAttribute('href') || '';
      if (href.startsWith('#') || a.hasAttribute('download') || /^(data|blob|javascript):/i.test(href)) return;
      e.preventDefault();
      if (/^https?:/i.test(href)) { openExternal(a.href); return; }
      const m = href.match(/([\w-]+)\/index\.html$/);
      go(m && byId[m[1]] ? 'topic/' + m[1] : 'library');
    }, true);
  });
  $('#rd-html').addEventListener('click', () => { const t = byId[reading]; if (t) download(t.id + '.html', 'text/html;charset=utf-8', t.html); });
  $('#rd-cdxml').addEventListener('click', () => { const t = byId[reading]; if (t && t.cdxml) download(t.id + '.cdxml', 'chemical/x-cdxml', t.cdxml); });
  $('#rd-studio').addEventListener('click', () => go('studio/' + reading));
  $('#rd-practice').addEventListener('click', () => {
    const doc = $('#rd-frame').contentDocument;
    const pills = doc ? $$('.pills button', doc) : [];
    const n = pills.findIndex(p => p.getAttribute('aria-current') === 'step') + 1;
    go('practice/' + reading + (n ? '/s' + n : ''));
  });
  function stepTopic(d) {
    const ids = DATA.topics.map(t => t.id);
    const i = ids.indexOf(reading);
    go('topic/' + ids[(i + d + ids.length) % ids.length]);
  }
  $('#rd-prev').addEventListener('click', () => stepTopic(-1));
  $('#rd-next').addEventListener('click', () => stepTopic(1));

  // ── 分子工作台 ──
  const MEX = [[N('邻甲氧基苯甲酸'), 'COc1ccccc1C(=O)O'], [N('阿司匹林'), 'CC(=O)Oc1ccccc1C(=O)O'], [N('咖啡因'), 'Cn1cnc2c1c(=O)n(C)c(=O)n2C'], [N('巴豆醛'), 'CC=CC=O'], [N('硝基苯'), '[O-][N+](=O)c1ccccc1'], [N('乳酸'), 'CC(O)C(=O)O'], [N('叔丁基正离子'), 'C[C+](C)C'], [N('甲基自由基'), '[CH3]'], [N('吡啶'), 'c1ccncc1'], [N('四面体中间体'), 'C[C:1]([OH:3])([O:2][H:9])[O+:4]([H:6])CC'], ['RuO₄', 'O=[Ru](=O)(=O)=O']];
  const chips = (sel, list) => { $(sel).innerHTML = list.map((e, i) => '<button type="button" class="chip" data-i="' + i + '">' + esc(T(e[0])) + '</button>').join(''); };
  $('#m-ex').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const ex = MEX[+b.dataset.i];
    $('#m-smi').value = ex[1];
    $('#m-hl').value = /:\d/.test(ex[1]) ? '1:purple,4:teal' : '';
    runMol();
  });
  $('#home-ethanol').onclick = () => {
    $('#m-smi').value = 'CCO';
    $('#m-hl').value = '';
    go('molecule');
  };
  let molShown = false;
  let mol = { svg: '', smi: '', a: null, d: null, tab: 'ir' };
  function highlights() {
    const o = {};
    $('#m-hl').value.split(',').forEach(p => { const a = p.trim().split(':'); if (a[0] && /^\d+$/.test(a[0])) o[+a[0]] = (a[1] || 'purple').trim(); });
    return o;
  }
  function runMol() {
    const s = $('#m-smi').value.trim();
    mol.smi = s; molShown = true;
    const st = $('#m-status');
    if (!s) { $('#m-svgbox').innerHTML = '<p class="err">' + T('输入一个 SMILES，例如 CCO。') + '</p>'; st.className = 'status'; st.innerHTML = ''; $('#m-tiles').innerHTML = ''; $('#m-groups').innerHTML = ''; $('#m-tabbody').innerHTML = ''; mol.a = mol.d = null; mol.svg = ''; return; }
    try {
      const svg = L.renderMolecule(s, { bondLength: 38, highlight: highlights(), lonePairs: $('#m-lp').checked ? undefined : false, showMaps: $('#m-maps').checked });
      const a = L.analyze(s), d = L.descriptors(s);
      mol = Object.assign(mol, { svg: L.standaloneSVG(svg), a, d });
      $('#m-svgbox').innerHTML = svg;
      const errs = a.issues.filter(x => x.level === 'error');
      st.className = 'status ' + (errs.length ? 'bad' : 'ok');
      st.innerHTML = (errs.length ? I.x : I.check) + '<span>' + (errs.length ? esc(errs.map(x => x.msg).join('；')) : T('每个原子的价层与形式电荷都自洽')) + '</span>';
      const tiles = [[T('分子式'), a.display], [T('分子量'), a.molecularWeight], [T('单同位素质量'), a.monoisotopicMass], [T('不饱和度'), a.unsaturation]];
      if (typeof a.ringsPlusPi === 'number' && a.ringsPlusPi !== a.unsaturation) tiles.push([T('环 + π（按此画法）'), a.ringsPlusPi]);
      tiles.push([T('电子总数'), a.electrons + ' · ' + (a.electrons % 2 ? T('奇') : T('偶'))], ['Ertl TPSA', d.tpsa + ' Å²'], ['HBD / HBA', d.hbd + ' / ' + d.hba], ['Fsp³', d.fsp3], [T('环 / 芳香环'), d.ringCount + ' / ' + d.aromaticRingCount]);
      $('#m-tiles').innerHTML = tiles.map(t => '<div class="tile"><b>' + esc(t[0]) + '</b><span>' + esc(t[1]) + '</span></div>').join('') +
        (a.species.length > 1 ? '<div class="tile" style="grid-column:1/-1"><b>' + T('组分') + '</b><span class="sm">' + esc(a.species.map(x => x.display).join(' + ')) + '</span></div>' : '');
      $('#m-groups').innerHTML = d.functionalGroups.length
        ? d.functionalGroups.map(g => '<span class="group" title="' + esc(isEN() ? g.zh : g.en) + '"><b>' + esc(gname(g)) + '</b><i>×' + g.count + '</i>' + (g.notes && g.notes.length ? '<i>' + esc(g.notes.join(' / ')) + '</i>' : '') + '</span>').join('')
        : '<span class="tiny">' + T('未检出含杂原子或多重键的官能团（饱和烃）。') + '</span>';
      renderTab();
      renderPc();
    } catch (e) {
      mol.svg = ''; mol.a = mol.d = null;
      $('#m-svgbox').innerHTML = '<p class="err">' + esc(errMsg(e)) + '</p>';
      st.className = 'status bad'; st.innerHTML = I.x + '<span>' + T('SMILES 无法解析') + '</span>';
      $('#m-tiles').innerHTML = ''; $('#m-groups').innerHTML = ''; $('#m-tabbody').innerHTML = '';
    }
  }
  function renderTab() {
    const a = mol.a, d = mol.d, box = $('#m-tabbody'), note = $('#m-tabnote');
    $$('#m-tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === mol.tab));
    if (!a || !d) { box.innerHTML = ''; note.textContent = ''; return; }
    note.textContent = '';
    if (mol.tab === 'ir') {
      note.textContent = d.irNote || '';
      box.innerHTML = d.irBands.length ? '<table class="data"><tr><th>' + T('波数 / cm⁻¹') + '</th><th>' + T('归属') + '</th><th>' + T('官能团') + '</th><th>' + T('峰形与备注') + '</th></tr>' + d.irBands.map(b => '<tr><td><code>' + esc(b.range) + '</code></td><td>' + esc(b.mode) + '</td><td>' + esc(b.group) + '</td><td>' + esc(b.shape + (b.note ? '（' + b.note + '）' : '')) + '</td></tr>').join('') + '</table>' : '<p class="empty">' + T('仅有饱和 C–H / C–C 骨架吸收（约 2850–2960 cm⁻¹）。') + '</p>';
    } else if (mol.tab === 'pka') {
      note.textContent = d.pkaNote || '';
      box.innerHTML = d.pkaSites.length ? '<table class="data"><tr><th>' + T('类型') + '</th><th>' + T('位点') + '</th><th>' + T('水相参考 pKa') + '</th><th>' + T('DMSO / 说明') + '</th></tr>' + d.pkaSites.map(p => '<tr><td>' + (p.role === 'acid' ? T('酸') : T('碱')) + '</td><td>' + esc(p.group) + '</td><td><code>' + esc(p.pkaWater || '—') + '</code></td><td>' + esc((p.pkaDmso ? p.pkaDmso + ' · ' : '') + (p.note || '')) + '</td></tr>').join('') + '</table>' : '<p class="empty">' + T('没有典型的弱酸或弱碱位点。') + '</p>';
    } else if (mol.tab === 'atoms') {
      const hyb = d.hybridization || [];
      box.innerHTML = '<table class="data"><tr><th>#</th><th>' + T('元素') + '</th><th>' + T('杂化') + '</th><th>' + T('映射号') + '</th><th>' + T('电荷') + '</th><th>H</th><th>' + T('孤对') + '</th><th>' + T('单电子') + '</th><th>' + T('价层电子') + '</th></tr>' + a.atoms.map((t, i) => '<tr><td>' + t.index + '</td><td><b>' + esc(t.el) + '</b></td><td>' + esc((hyb[i] && hyb[i].hybridization) || '—') + '</td><td>' + (t.map == null ? '' : t.map) + '</td><td>' + t.charge + '</td><td>' + t.h + '</td><td>' + (t.lonePairs == null ? '—' : t.lonePairs) + '</td><td>' + (t.unpaired || '') + '</td><td>' + (t.shellElectrons == null ? '—' : t.shellElectrons) + '</td></tr>').join('') + '</table>';
    } else {
      const sc = d.stereocenters || { chiralCandidates: [], ezCandidates: [] };
      const lip = d.lipinski || {};
      const lipTxt = typeof lip.violations === 'number' ? (lip.violations ? T('{n} 项不符合', { n: lip.violations }) : T('全部符合')) : (lip.pass === false ? T('不符合') : T('符合'));
      const rows = [[T('重原子数'), d.heavyAtoms], [T('可旋转键'), d.rotatableBonds], [T('sp³ 碳 / 碳总数'), d.sp3Carbons + ' / ' + d.carbonCount], [T('Lipinski 五规则'), lipTxt], [T('潜在手性碳'), sc.chiralCandidates.length ? '#' + sc.chiralCandidates.join(SEP() + '#') : T('无')], [T('潜在 E/Z 双键'), sc.ezCandidates.length ? T('{n} 处', { n: sc.ezCandidates.length }) : T('无')], [T('电子奇偶'), a.electrons % 2 ? T('奇') : T('偶')]];
      box.innerHTML = '<table class="data">' + rows.map(r => '<tr><td style="width:220px;color:var(--ink-2)">' + esc(r[0]) + '</td><td><code>' + esc(r[1]) + '</code></td></tr>').join('') + '</table>' + ((a.notes || []).length ? '<ul class="issues" style="margin-top:14px">' + a.notes.map(n => '<li class="info">' + esc(n) + '</li>').join('') + '</ul>' : '');
    }
  }
  $('#m-tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { mol.tab = b.dataset.tab; renderTab(); } });
  ['#m-smi', '#m-hl'].forEach(s => $(s).addEventListener('input', runMol));
  ['#m-lp', '#m-maps'].forEach(s => $(s).addEventListener('change', runMol));
  $('#m-svg').addEventListener('click', () => { if (mol.svg) download('structure.svg', 'image/svg+xml;charset=utf-8', mol.svg); });
  $('#m-copy').addEventListener('click', () => { if (mol.smi) copy(mol.smi, 'SMILES'); });
  $('#m-cdxml').addEventListener('click', () => {
    try { download(safeName(mol.a ? mol.a.formula : 'structure') + '.cdxml', 'chemical/x-cdxml', L.moleculeToCDXML(mol.smi, { lonePairs: $('#m-lp').checked ? undefined : false })); }
    catch (e) { toast(errMsg(e), 'bad'); }
  });
  let molDirty = true;
  onShow.molecule = () => { if (molDirty || mol.smi !== $('#m-smi').value.trim()) { molDirty = false; runMol(); } };

  // ── 反应与对比 ──
  const RX = [
    [N('Fischer 酯化'), 'CC(=O)O.OCC>>CC(=O)OCC.O'],
    [N('乙烯加溴'), 'C=C.BrBr>>BrCCBr'],
    [N('SN2 · 自动映射'), 'CCBr.[OH-]>>CCO.[Br-]'],
    [N('SN2 · 原子映射'), '[CH3:1][Br:2].[OH-:3]>>[CH3:1][OH:3].[Br-:2]'],
    [N('¹⁸O 示踪酯化'), 'CC(=O)[18OH].OCC>>CC(=O)OCC.[18OH2]'],
    [N('多环缩环 · 结构示例'), 'C1CCCCC1'.repeat(3) + '>>' + 'C1CCCC1C'.repeat(3)],
    [N('2048 原子 · 长链取代'), 'C'.repeat(2046) + 'Br.[OH-]>>' + 'C'.repeat(2046) + 'O.[Br-]'],
    [N('羟醛缩合'), 'CC=O.CC=O>>CC=CC=O.O'],
    ['Diels–Alder', 'C=CC=C.C=CC=O>>O=CC1CC=CCC1'],
    [N('烯烃 + HBr'), 'C=CC.Br>>CC(Br)C'],
    [N('苯溴代'), 'c1ccccc1.BrBr>>Brc1ccccc1.Br'],
    [N('漏写水（不守恒）'), 'CC(=O)O.OCC>>CC(=O)OCC'],
  ];

  $('#r-ex').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { $('#r-rx').value = RX[+b.dataset.i][1]; runRx(); } });
  function workflowOptions() {
    return { map: $('#r-map').checked, reshiki: $('#r-edit').checked, nmr: $('#r-nmr').checked };
  }
  let runCommands = '';
  function workflowCommand() {
    const opts = workflowOptions();
    const extras = [opts.map && 'mapping', (opts.reshiki || opts.nmr) && 'reshiki'].filter(Boolean).join(',') || 'rdkit';
    const pkg = DATA.kit ? './organic_chemistry_reaction-' + DATA.version + '-py3-none-any.whl' : '.';
    runCommands = 'python -m pip install "' + pkg + '[node,' + extras + ']"\nochem research --input workflow.json -o report.zip';
  }
  $$('.rx-options input').forEach(el => el.addEventListener('change', workflowCommand));
  workflowCommand();
  $('#r-workflow').addEventListener('click', () => {
    const workflow = { schema: 'ocg-workflow/1', ...workflowOptions(), reactions: [$('#r-rx').value.trim()] };
    download('workflow.json', 'application/json', JSON.stringify(workflow, null, 2));
  });
  $('#r-command').addEventListener('click', () => copy(runCommands, T('命令')));
  $('#r-neighbors').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (b) { $('#r-rx').value = b.dataset.rxn; runRx(); $('#r-rx').focus(); }
  });
  function showModel(raw) {
    const pred = L.classifyReaction(raw, DATA.reactionModel);
    const label = DATA.reactionModel.labels[pred.label || pred.reason];
    $('#r-family').textContent = label[isEN() ? 1 : 0];
    $('#r-topic').hidden = !label[2];
    if (label[2]) $('#r-topic').href = '#topic/' + label[2];
    $('#r-neighbors').innerHTML = pred.neighbors.filter(m => m.reaction !== raw).map(m => {
      const pct = Math.round(m.similarity * 100);
      return '<button type="button" class="rx-match" title="' + esc(T('载入相似样例')) + '" data-rxn="' + esc(m.reaction) + '"><code>' + esc(m.reaction) + '</code><i><b style="width:' + pct + '%"></b></i><strong>' + pct + '%</strong></button>';
    }).join('');
    $('#r-model').hidden = false;
  }
  // 不守恒时给出配平建议；点按把配平后的反应式填回输入框。带 * 的是程序补上的物种
  function balanceHint(raw) {
    let b;
    try { b = L.balanceReaction(raw); } catch { return ''; }
    const list = (b.solutions || []).slice(0, b.detail ? 3 : 1); // 没有附带说明的第一个答案把握较大，其余的只会添乱
    if (!list.length) return '';
    return '<div class="rx-fix" style="margin-top:14px"><p class="tiny" style="margin:0 0 6px">' + T('配平建议（点按填入，带 * 的是提议补上的物种）') + '</p><div class="chips">' +
      list.map(s => '<button type="button" class="chip" data-fix="' + esc(s.reactionSmiles) + '">' + esc(s.equation) + '</button>').join('') + '</div>' + (b.detail ? '<p class="tiny" style="margin:8px 0 0">' + esc(b.detail) + '</p>' : '') + '</div>';
  }
  $('#r-out').addEventListener('click', e => {
    const b = e.target.closest('[data-fix]');
    if (b) { $('#r-rx').value = b.dataset.fix; runRx(); }
    if (e.target.matches('.rx-mapped input')) e.target.select();
    const button = e.target.closest('.rx-mapped button');
    if (button) copy($('input', button.parentElement).value, 'SMILES');
  });
  // 切换候选只重算指定编号下的变化，保留最初推断的来源、提示和候选集。
  let rxView;
  const inspectMapping = mappingInspector($('#r-out'), { esc, download, T, probe: L.isotopeProbe, source: $('#r-rx'),
    refocus(map) {
      const host = $('#r-figure');
      if ((+host.dataset.focus || 0) === map) return;
      host.dataset.focus = map;
      host.innerHTML = reactionFigure(rxView.center, rxView.raw, map);
      if (!map) revealReactionCenter();
    },
  });
  $('#r-out').addEventListener('change', e => {
    if (e.target.id !== 'r-choice') return;
    const n = +e.target.value, first = rxView.result.center;
    const c = n ? L.checkReaction(first.mapping.alternatives[n - 1], { autoMap: false }).center : first;
    rxView.center = c;
    rxView.choice = n;
    $('#r-mapped').value = c.mapping.reaction;
    $('#r-figure').dataset.focus = 0;
    $('#r-figure').innerHTML = reactionFigure(c, rxView.raw);
    revealReactionCenter();
    $('#r-changes').innerHTML = centerChanges(c);
    inspectMapping(rxView.raw, first.mapping, n);
  });
  function centerPanel(c, m, choice) {
    if (c.status === 'unmapped') {
      const reasons = {
        provided: T('两侧没有可匹配的映射号。请给同一原子使用相同编号。'),
        unbalanced: T('反应式不守恒，已跳过自动映射。请先配平。'),
        atom_inventory: T('两侧单独列出的原子无法一一对应。请统一两侧氢原子的显式写法。'),
        size_limit: T('自动映射每侧最多支持 2048 个显式原子。请提供原子映射号。'),
        search_limit: T('达到搜索上限，未找到映射。请提供原子映射号。'),
      };
      return '<p class="rx-center tiny">' + (reasons[m.reason] || T('请提供原子映射号以比较反应中心。')) + '</p>';
    }
    if (c.status === 'invalid') return '<p class="rx-center">' + T('无法比较反应中心。请核对价键和映射号，确保编号在每侧唯一且对应相同元素和同位素。') + '</p>';
    const partial = c.status === 'partial', inferred = m.source === 'inferred';
    const source = inferred ? T('自动推断') : T('沿用输入编号');
    const caution = [];
    if (m.symmetryCollapsed) caution.push('<strong class="rx-symmetry">' + T('已合并仅交换对称等价原子编号的方案。') + '</strong>');
    if (m.ambiguous) caution.push(T('有多个不同的映射方案得分相同，请比较原子去向。'));
    else if (inferred) caution.push(T('映射根据结构变化推断，请核对原子来源。'));
    if (m.truncated) caution.push(T('还可能有其他得分相同的方案。'));
    const count = Math.min(4, m.alternatives.length + 1);
    const chooser = count > 1 ? '<label class="rx-choice">' + T('比较映射') +
      '<select id="r-choice" aria-describedby="r-caution">' +
      Array.from({ length: count }, (_, n) => '<option value="' + n + '"' + (n === choice ? ' selected' : '') + '>' +
        T('方案 {i} / {count}', { i: n + 1, count }) + '</option>').join('') + '</select></label>' : '';
    const mapped = inferred && m.reaction ? '<div class="rx-mapped"><label class="tiny" for="r-mapped">' + T('映射 SMILES') + '</label>' +
      '<input id="r-mapped" readonly spellcheck="false" value="' + esc(c.mapping.reaction) + '"><button type="button" class="btn sm">' + I.copy + T('拷贝') + '</button></div>' : '';
    return '<section class="rx-center"><div class="rx-top"><h3>' + T('反应中心 · 净变化') + '</h3><span class="badge ' + (partial || m.ambiguous || m.truncated ? 'warn' : 'neutral') + '">' +
      source + ' · ' + T('匹配 {n} 个原子', { n: c.matched }) + '</span></div>' +
      (caution.length ? '<div class="rx-comparison">' + chooser + '<p class="rx-caution' + (m.ambiguous || m.truncated ? ' warn' : '') + '" id="r-caution">' + caution.join(' ') + '</p></div>' : '') + mapped +
      (m.analysis ? '<div class="rx-inspector"></div>' : '') +
      '<div id="r-changes" aria-live="polite" aria-atomic="true">' + centerChanges(c) + '</div></section>';
  }
  function centerChanges(c) {
    const rows = [], notes = [];
    if (c.status === 'partial') notes.push(c.reason === 'not_conserved'
      ? T('反应式不守恒，净变化仅供参考。')
      : T('映射不完整，只能比较两侧匹配的原子，可能遗漏变化。'));
    if (c.missingLeft.length) notes.push(T('反应物缺少映射号 {maps}。', { maps: c.missingLeft.join(SEP()) }));
    if (c.missingRight.length) notes.push(T('产物缺少映射号 {maps}。', { maps: c.missingRight.join(SEP()) }));
    const row = (name, text) => rows.push('<li><b>' + esc(name) + '</b><span>' + esc(text) + '</span></li>');
    const kinds = { formed: T('成键'), broken: T('断键'), order: T('键级变化') };
    for (const b of c.bonds) {
      const name = b.maps.map((m, i) => b.elements[i] + m).join('–');
      row(name, kinds[b.kind] + ' ' + b.before + ' → ' + b.after);
    }
    const properties = { charge: T('形式电荷'), h: T('附带氢数'), nonbonding: T('非键电子'), unpaired: T('未配对电子') };
    const value = n => n == null ? T('未知') : String(n);
    for (const a of c.atoms) {
      const changes = Object.keys(properties).filter(k => a.before[k] !== a.after[k])
        .map(k => properties[k] + ' ' + value(a.before[k]) + ' → ' + value(a.after[k]));
      if (changes.length) row(a.el + a.map, changes.join(' · '));
    }
    if (!rows.length && c.matched) notes.push(T('匹配范围内未检测到净变化。'));
    if (c.ignoredKekuleBonds) notes.push(T('已忽略芳环等价画法中的 {n} 处键级差异。', { n: c.ignoredKekuleBonds }));
    if (c.atoms.some(a => a.before.h !== a.after.h)) notes.push(T('附带氢数包括隐含氢和方括号内的氢计数，不含单独列出的氢原子。'));
    notes.push(T('净变化不能证明反应机理或立体化学。'));
    return (rows.length ? '<ul>' + rows.join('') + '</ul>' : '') + '<p class="tiny">' + esc(notes.join(' ')) + '</p>';
  }
  function reactionFigure(c, raw, focusMap = 0) {
    try {
      const p = L.parseReaction(c.mapping.reaction || raw);
      const view = c.matched > 12 || raw.length > 96 ? 'rx-side wide' : 'rx-side';
      const targets = !!rxView.result.center.mapping.analysis;
      const side = (s, label) => '<div class="' + view + '" role="group" aria-label="' + label + '">' +
        L.renderReactionSide(s, c, { atomTargets: targets, localView: true, focusMap }) + '</div>';
      if (!p.left || !p.right || (!c.matched && raw.length > 2000)) return '';
      const l = side(p.left, T('反应物')), r = side(p.right, T('产物'));
      const hint = l.includes('data-local-view=') || r.includes('data-local-view=') ? '<p class="rx-local">' + T('局部结构 · 省略号表示结构向外延伸，计算仍覆盖全部原子。') + '</p>' : '';
      if (l && r) return hint + '<div class="eq">' + l + '<div class="arr">' + I.longArrow + '</div>' + r + '</div>';
    } catch { /* 保留可用的文字结果 */ }
    return '';
  }
  // 长链可能把反应位点挤出视口。只滚动结构图自身，不改变页面或输入框的焦点。
  function revealReactionCenter() {
    for (const side of $$('#r-figure .rx-side')) {
      if (side.scrollWidth <= side.clientWidth && side.scrollHeight <= side.clientHeight) continue;
      side.tabIndex = 0;
      const halo = $('circle[style*="--t-fill"]', side);
      if (!halo) continue;
      const box = side.getBoundingClientRect(), point = halo.getBoundingClientRect();
      side.scrollLeft = point.left - box.left + (point.width - side.clientWidth) / 2;
      side.scrollTop = point.top - box.top + (point.height - side.clientHeight) / 2;
    }
  }
  function runRx(keepChoice) {
    $('#r-model').hidden = true;
    const out = $('#r-out');
    const raw = $('#r-rx').value.trim();
    try {
      if (keepChoice !== true || rxView?.raw !== raw) {
        const result = L.checkReaction(raw, { explainMapping: true });
        rxView = { raw, result, center: result.center, choice: 0 };
      }
      const { result: r, center, choice } = rxView;
      const vis = '<div id="r-figure">' + reactionFigure(center, raw) + '</div>';
      const side = (h, s) => '<div class="side-' + h + '"><h4>' + (h === 'l' ? T('反应物') : T('产物')) + '</h4><dl><dt>' + T('分子式') + '</dt><dd>' + esc(s.formula) + '</dd><dt>' + T('电荷') + '</dt><dd>' + esc(s.charge) + '</dd><dt>' + T('电子总数') + '</dt><dd>' + esc(s.electrons) + '</dd></dl></div>';
      out.innerHTML = '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:6px"><span class="badge ' + (r.balanced ? 'ok' : 'bad') + '">' + (r.balanced ? I.check + T('守恒') : I.x + T('不守恒')) + '</span><span class="tiny">' + T('元素 · 同位素 · 电荷 · 电子 · 映射号') + '</span></div>' + vis +
        '<div class="ledger" style="margin-top:10px">' + side('l', r.left) + '<div class="eqs">' + (r.balanced ? '=' : '≠') + '</div>' + side('r', r.right) + '</div>' +
        (r.issues.length ? '<ul class="issues" style="margin-top:14px">' + r.issues.map(x => '<li class="' + esc(x.level) + '">' + esc(x.msg) + '</li>').join('') + '</ul>' : '') +
        (r.balanced ? '' : balanceHint(raw)) + centerPanel(center, r.center.mapping, choice);
      revealReactionCenter();
      inspectMapping(raw, r.center.mapping, choice);
      try { showModel(raw); } catch { /* Keep the balance visible for unsupported inputs. */ }
    } catch (e) { out.innerHTML = '<p class="err" style="color:var(--bad);margin:0">' + esc(errMsg(e)) + '</p>'; }
  }
  $('#r-rx').addEventListener('input', runRx);
  $('#home-draw').onclick = () => canvasEditor.open();
  const canvasEditor = window.OCGEditor.install({
    $, T, download,
    inspect(format, value) {
      if (!value || value.length > 2000) throw new Error();
      if (format === 'smiles') {
        const a = L.analyze(value);
        return { text: a.display + '  ·  ' + a.molecularWeight + ' g/mol', warn: !a.ok };
      }
      const { left, right } = L.parseReaction(value);
      if (!left || !right) return { text: T('缺少反应角色'), warn: true };
      if (!L.checkReaction(value, { autoMap: false }).balanced) return { text: T('不守恒'), warn: true };
      const pred = L.classifyReaction(value, DATA.reactionModel);
      const label = DATA.reactionModel.labels[pred.label || pred.reason];
      return { text: T('守恒') + '  ·  ' + label[isEN() ? 1 : 0], warn: false };
    },
    validate(format, value) {
      if (!value) throw new Error(T('画布为空。'));
      if (format === 'smiles') {
        L.analyze(value);
      } else {
        const { left, right } = L.parseReaction(value);
        if (!left || !right) throw new Error(T('反应两侧都要有结构。'));
        L.checkReaction(value, { autoMap: false });
      }
    },
    apply(format, value) {
      if (format === 'smiles') {
        $('#m-smi').value = value;
        $('#m-hl').value = '';
        runMol();
        go('molecule');
      } else {
        $('#r-rx').value = value;
        runRx();
        go('reaction');
      }
    },
  });

  const CX = [[N('阿司匹林 vs 水杨酸'), 'CC(=O)Oc1ccccc1C(=O)O', 'Oc1ccccc1C(=O)O'], [N('乙醇 vs 甲醚'), 'CCO', 'COC'], [N('乙醇 vs 丙醇'), 'CCO', 'CCCO'], [N('吡啶两种写法'), 'c1ccncc1', 'C1=CC=NC=C1']];
  function renderChips() { chips('#m-ex', MEX); chips('#r-ex', RX); chips('#c-ex', CX); }
  renderChips();
  // 引擎只给中文的两处：关系判断按已知的几种翻译；官能团清单改用描述符里的英文名
  const RELATIONS = [N('不同分子'), N('相同连接性'), N('构造异构体（同分异构）')];
  function relation(s) {
    const m = /^同系物（相差 (\d+) 个 CH₂）$/.exec(s);
    return m ? T('同系物（相差 {n} 个 CH₂）', { n: +m[1] }) : RELATIONS.includes(s) ? T(s) : s;
  }
  function groupList(smi, side) {
    const list = isEN() ? L.descriptors(smi).functionalGroups.map(g => gname(g) + ' (' + g.count + ')') : side.functionalGroups;
    return list.join(SEP()) || T('无官能团');
  }
  $('#c-ex').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { const x = CX[+b.dataset.i]; $('#c-a').value = x[1]; $('#c-b').value = x[2]; runCmp(); } });
  function gauge(v) {
    const r = 42, c = 2 * Math.PI * r, f = Math.max(0, Math.min(1, v));
    return '<svg viewBox="0 0 104 104" aria-hidden="true"><circle cx="52" cy="52" r="' + r + '" fill="none" stroke="var(--sunk)" stroke-width="10"/><circle cx="52" cy="52" r="' + r + '" fill="none" stroke="var(--accent)" stroke-width="10" stroke-linecap="round" stroke-dasharray="' + (c * f).toFixed(1) + ' ' + c.toFixed(1) + '" transform="rotate(-90 52 52)"/></svg>';
  }
  function runCmp() {
    const A = $('#c-a').value.trim(), B = $('#c-b').value.trim(), out = $('#c-out');
    const fig = (el, s) => { try { el.innerHTML = L.renderMolecule(s, { bondLength: 34 }); } catch (e) { el.innerHTML = '<p class="err">' + esc(errMsg(e)) + '</p>'; } };
    fig($('#c-fa'), A); fig($('#c-fb'), B);
    try {
      const c = L.compareMolecules(A, B);
      const sign = v => (v >= 0 ? '+' : '') + v;
      const add = c.delta.addedGroups.map(g => '+' + gname(g) + (g.delta > 1 ? '×' + g.delta : '')).join(SEP()) || T('无');
      const rem = c.delta.removedGroups.map(g => '−' + gname(g) + (Math.abs(g.delta) > 1 ? '×' + Math.abs(g.delta) : '')).join(SEP()) || T('无');
      out.innerHTML = '<div class="comparison-summary"><div class="gauge">' + gauge(c.tanimoto) + '<div><span class="tag">Tanimoto</span><div class="v">' + c.tanimoto + '</div><span class="badge neutral">' + esc(relation(c.relationship)) + '</span></div></div>' +
        '<div class="tiles"><div class="tile"><b>' + T('Δ 分子式') + '</b><span>' + esc(c.delta.formulaDiff) + '</span></div><div class="tile"><b>' + T('Δ 分子量') + '</b><span>' + sign(c.delta.mwDiff) + '</span></div><div class="tile"><b>Δ TPSA</b><span>' + sign(c.delta.tpsaDiff) + ' Å²</span></div><div class="tile"><b>' + T('Δ 不饱和度') + '</b><span>' + sign(c.delta.unsaturationDiff) + '</span></div></div></div>' +
        '<ul class="issues" style="margin-top:16px"><li class="info">' + esc(T('{x}（{f}）：{groups}', { x: 'A', f: c.a.display, groups: groupList(A, c.a) })) + '</li><li class="info">' + esc(T('{x}（{f}）：{groups}', { x: 'B', f: c.b.display, groups: groupList(B, c.b) })) + '</li><li class="info">' + esc(T('官能团变化：新增 {add}；减少 {rem}', { add, rem })) + '</li></ul>';
    } catch (e) { out.innerHTML = '<p style="color:var(--bad);margin:0">' + esc(errMsg(e)) + '</p>'; }
  }
  $('#c-a').addEventListener('input', runCmp);
  $('#c-b').addEventListener('input', runCmp);
  let rxDone = false;
  onShow.reaction = id => {
    if (!rxDone) { rxDone = true; runRx(); runCmp(); }
    if (id && !relanging && DATA.schemes && Object.hasOwn(DATA.schemes, id)) {
      const example = DATA.schemes[id];
      $('#r-rx').value = example.reaction;
      runRx();
      canvasEditor.open(example.drawing, 'rsk');
      history.replaceState(null, '', '#reaction');
    }
  };

  // ── 机理工作室 ──
  let samples = [];
  function renderSamples() {
    const keep = samples.length ? $('#s-sample').value : '';
    samples = DATA.topics.filter(t => t.spec).map(t => ({ key: t.id, label: T('专题 · {name}', { name: tx(t, 'short') }), spec: tx(t, 'spec') })).concat(DATA.demos.map(d => ({ key: d.id, label: T('示例 · {name}', { name: tx(d, 'label') }), spec: tx(d, 'spec') })));
    $('#s-sample').innerHTML = '<option value="" disabled>' + T('载入示例…') + '</option>' + samples.map(s => '<option value="' + esc(s.key) + '">' + esc(s.label) + '</option>').join('');
    $('#s-sample').value = keep;
  }
  renderSamples();
  // sample / text：记住载入的示例和原文，切换语言时只替换没改过的示例
  const studio = { spec: null, report: null, i: 0, name: 'spec.json', loaded: false, sample: '', text: '' };
  function loadSpec(spec, name) {
    $('#s-spec').value = typeof spec === 'string' ? spec : JSON.stringify(spec, null, 2);
    studio.name = name || 'spec.json'; studio.i = 0; studio.sample = ''; studio.text = '';
    $('#s-pos').textContent = studio.name;
    runStudio();
  }
  function loadSample(key) {
    const s = samples.find(x => x.key === key); if (!s) return;
    $('#s-sample').value = key;
    loadSpec(s.spec, key + '.json');
    studio.sample = key; studio.text = $('#s-spec').value;
  }
  function relangStudio() {
    if (!studio.report && !studio.loaded) return;
    const i = studio.i;
    if (studio.sample && $('#s-spec').value === studio.text) loadSample(studio.sample); else runStudio();
    if (studio.report && studio.report.frames.length) { studio.i = Math.min(i, studio.report.frames.length - 1); showFrame(); }
  }
  $('#s-sample').addEventListener('change', e => loadSample(e.target.value));
  $('#s-file').addEventListener('change', e => {
    const f = e.target.files && e.target.files[0]; if (!f) return;
    const r = new FileReader();
    r.onload = () => { $('#s-sample').value = ''; loadSpec(String(r.result), f.name); };
    r.readAsText(f); e.target.value = '';
  });
  function ring(ok, frac) {
    const r = 23, c = 2 * Math.PI * r;
    const col = ok ? 'var(--ok)' : 'var(--bad)';
    return '<svg class="ring" viewBox="0 0 56 56" aria-hidden="true"><circle cx="28" cy="28" r="' + r + '" fill="none" stroke="var(--sunk)" stroke-width="6"/><circle cx="28" cy="28" r="' + r + '" fill="none" stroke="' + col + '" stroke-width="6" stroke-linecap="round" stroke-dasharray="' + (c * frac).toFixed(1) + ' ' + c.toFixed(1) + '" transform="rotate(-90 28 28)"/><text x="28" y="33" text-anchor="middle" font-size="15" font-weight="700" fill="' + col + '">' + (ok ? '✓' : '✕') + '</text></svg>';
  }
  function runStudio() {
    const v = $('#s-verdict');
    let spec;
    try { spec = JSON.parse($('#s-spec').value); }
    catch (e) {
      studio.spec = studio.report = null;
      v.innerHTML = ring(false, 0) + '<div><b>' + T('JSON 无法解析') + '</b><span>' + esc(errMsg(e)) + '</span></div>';
      $('#s-strip').innerHTML = ''; $('#s-fig').innerHTML = '<p class="err">' + T('修正 JSON 后再核验。') + '</p>'; $('#s-cap').textContent = ''; $('#s-species').innerHTML = ''; $('#s-checks').innerHTML = ''; $('#s-count').textContent = '';
      return;
    }
    let rep;
    try { rep = L.verifyMechanism(spec, { includeScene: true }); }
    catch (e) { rep = { ok: false, frames: [], checks: [{ ok: false, level: 'error', name: T('规格错误'), detail: errMsg(e), frame: null }], summary: { total: 1, passed: 0, errors: 1, warnings: 0 } }; }
    studio.spec = spec; studio.report = rep;
    const s = rep.summary;
    const can = rep.ok && rep.frames.length > 0;
    v.innerHTML = ring(rep.ok, s.total ? s.passed / s.total : 0) +
      '<div><b>' + (rep.ok ? T('核验通过') : T('核验未通过')) + '</b><span>' + esc((spec.title || spec.id || T('未命名机理')) + ' · ' + T('{passed}/{total} 项 · {errors} 错误 · {warnings} 提醒', s) + (s.skipped ? ' · ' + T('{skipped} 项没有核对', s) : '')) + '</span></div>' +
      '<div class="acts"><button class="btn" type="button" id="s-dl-html"' + (can ? '' : ' disabled') + '>' + I.down + T('离线页面') + '</button><button class="btn" type="button" id="s-dl-cdx"' + (can ? '' : ' disabled') + '>' + I.down + 'CDXML</button><button class="btn" type="button" id="s-dl-svg"' + (rep.frames.length ? '' : ' disabled') + '>' + I.down + T('本帧 SVG') + '</button></div>';
    $('#s-dl-html').onclick = exportHtml;
    $('#s-dl-cdx').onclick = exportCdxml;
    $('#s-dl-svg').onclick = exportFrameSvg;
    studio.i = Math.min(studio.i, Math.max(0, rep.frames.length - 1));
    $('#s-strip').innerHTML = rep.frames.map((f, i) => {
      const bad = rep.checks.some(c => c.frame === i && !c.ok);
      return '<button type="button" role="tab" data-i="' + i + '" class="' + (bad ? 'bad' : '') + '" title="' + esc(f.title) + '"><i>' + (i + 1) + '</i><span>' + esc(f.title) + '</span></button>';
    }).join('');
    showFrame();
  }
  function showFrame() {
    const rep = studio.report;
    if (!rep) return;
    const n = rep.frames.length;
    $$('#s-strip button').forEach((b, i) => { b.classList.toggle('on', i === studio.i); b.setAttribute('aria-selected', i === studio.i); });
    const general = rep.checks.filter(c => c.frame == null && !c.ok);
    syncExplain();
    if (!n) {
      $('#s-fig').innerHTML = '<p class="err">' + T('没有可显示的帧。') + '</p>'; $('#s-cap').textContent = ''; $('#s-species').innerHTML = '';
      $('#s-checks').innerHTML = general.map(c => '<li class="' + esc(c.level) + '"><span><b>' + esc(c.name) + '</b>：' + esc(c.detail) + '</span></li>').join('');
      $('#s-count').textContent = '';
      return;
    }
    const f = rep.frames[studio.i];
    $('#s-fig').innerHTML = f.svg && !f.error ? f.svg : '<p class="err">' + esc(f.error || T('未绘制')) + '</p>';
    $('#s-cap').textContent = ((studio.spec.frames && studio.spec.frames[studio.i]) || {}).caption || '';
    $('#s-species').innerHTML = (f.species || []).map(sp => '<span title="' + esc(sp.label) + '">' + esc(sp.id) + ' · ' + esc(sp.display) + '</span>').join('') + (f.hidden || []).map(h => '<span title="' + esc(T('未画出，参与守恒')) + '">' + esc(T('（{x}）', { x: h.label || T('未画出') })) + esc(h.display) + '</span>').join('');
    const mine = rep.checks.filter(c => c.frame === studio.i);
    const bad = mine.filter(c => !c.ok).concat(studio.i === 0 ? general : []);
    const shown = bad.length ? bad : mine.slice(0, 8);
    $('#s-count').textContent = T('{ok}/{all} 通过 · 帧 {i} / {n}', { ok: mine.filter(c => c.ok).length, all: mine.length, i: studio.i + 1, n });
    $('#s-checks').innerHTML = shown.length ? shown.map(c => '<li class="' + (c.ok ? 'pass' : esc(c.level)) + '"><span><b>' + esc(c.name) + '</b>：' + esc(c.detail) + '</span></li>').join('') + (!bad.length && mine.length > shown.length ? '<li class="pass"><span>' + T('另有 {n} 项通过', { n: mine.length - shown.length }) + '</span></li>' : '') : '<li class="info"><span>' + T('本帧没有单独的核验项。') + '</span></li>';
  }
  $('#s-strip').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { studio.i = +b.dataset.i; showFrame(); } });
  function exportHtml() {
    const { spec, report } = studio;
    if (!spec || !report || !report.ok) return;
    let cdxml;
    try { cdxml = L.mechanismToCDXML(spec, { report }).cdxml; } catch (e) { cdxml = undefined; }
    try { download(safeName(spec.id) + '.html', 'text/html;charset=utf-8', L.buildPage(spec, { report, cdxml })); }
    catch (e) { toast(errMsg(e), 'bad'); }
  }
  function exportCdxml() {
    const { spec, report } = studio;
    if (!spec || !report) return;
    try { download(safeName(spec.id) + '.cdxml', 'chemical/x-cdxml', L.mechanismToCDXML(spec, { report }).cdxml); }
    catch (e) { toast(errMsg(e), 'bad'); }
  }
  function exportFrameSvg() {
    const f = studio.report && studio.report.frames[studio.i];
    if (f && f.svg) download(safeName(studio.spec.id) + '-frame-' + (studio.i + 1) + '.svg', 'image/svg+xml;charset=utf-8', L.standaloneSVG(f.svg));
  }
  $('#s-run').addEventListener('click', runStudio);
  let typing = null;
  $('#s-spec').addEventListener('input', () => { clearTimeout(typing); typing = setTimeout(runStudio, 450); });
  $('#s-spec').addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); runStudio(); return; }
    if (e.key === 'Tab' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      const ta = e.target, s = ta.selectionStart;
      ta.setRangeText('  ', s, ta.selectionEnd, 'end');
    }
  });
  onShow.studio = arg => {
    if (relanging) return; // 切换语言时的重画不重新载入，免得盖掉编辑
    if (arg && byId[arg] && byId[arg].spec) { loadSample(arg); return; }
    if (!studio.loaded) { studio.loaded = true; loadSample(DATA.stageTopic); }
  };

  // ── 联网与模型（默认关闭）──
  // 网页版：只有化学数据库查询，直接 fetch。macOS App：一律经原生通道 ocgNet（地址白名单、钥匙串里的密钥）。
  const NET = MAC && window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.ocgNet;
  const native = (op, args) => NET.postMessage(Object.assign({ op }, args || {}));
  const net = {
    cfg: { lookups: false, ai: false, provider: 'anthropic', anthropic: { baseURL: O.PROVIDERS.anthropic.baseURL, model: O.PROVIDERS.anthropic.model }, openai: { baseURL: '', model: '' } },
    keys: { anthropic: { saved: false, ok: false, host: '' }, openai: { saved: false, ok: false, host: '' } },
    models: { anthropic: O.CLAUDE_MODELS.slice(), openai: [] },
    count: 0,
  };
  const cur = () => net.cfg[net.cfg.provider];
  const netOn = () => net.cfg.lookups || !!(NET && net.cfg.ai);
  function aiReady() {
    if (!NET || !net.cfg.ai) return false;
    const c = cur();
    if (!c.baseURL || !c.model) return false;
    return !!net.keys[net.cfg.provider].ok || (net.cfg.provider === 'openai' && O.isLocalURL(c.baseURL));
  }
  function aiMissing() {
    if (!NET) return T('只有 macOS App 提供');
    if (!net.cfg.ai) return T('开关没有打开');
    const c = cur();
    if (!c.baseURL) return T('缺接口地址');
    if (!c.model) return T('缺模型名');
    return T('缺密钥');
  }
  function applyState(st) {
    if (!st) return;
    net.cfg = { lookups: !!st.lookups, ai: !!st.ai, provider: st.provider === 'openai' ? 'openai' : 'anthropic', anthropic: Object.assign({}, st.anthropic), openai: Object.assign({}, st.openai) };
    if (st.keys) net.keys = st.keys;
  }
  async function loadNet() {
    if (NET) { try { applyState(await native('config.get')); } catch (e) { toast(T('读取联网设置失败：{e}', { e: errMsg(e) }), 'bad'); } }
    else { try { net.cfg.lookups = !!JSON.parse(localStorage.getItem('ocg.online') || '{}').lookups; } catch (e) { /* 本地存储不可用 */ } }
    renderNet();
  }
  async function saveNet() {
    try {
      if (NET) applyState(await native('config.set', { config: net.cfg }));
      else localStorage.setItem('ocg.online', JSON.stringify({ lookups: net.cfg.lookups }));
    } catch (e) {
      toast(errMsg(e), 'bad');
      if (NET) { try { applyState(await native('config.get')); } catch (e2) { /* 保持界面状态 */ } }
    }
    renderNet();
  }
  function netErr(e) {
    const m = errMsg(e).replace(/OPSIN|PubChem/g, T('数据库'));
    return /Failed to fetch|NetworkError|Load failed/i.test(m) ? T('网络不通，或请求被浏览器拦截') : m;
  }
  function renderNetStat() {
    const el = $('#stat-net');
    if (el) el.innerHTML = '<b>' + net.count + '<small></small></b><span>' + (netOn() ? T('本次网络请求') : T('网络请求')) + '</span>';
  }
  function fillModels() {
    const list = net.models[net.cfg.provider] || [];
    $('#set-models').innerHTML = list.map(m => '<option value="' + esc(m) + '"></option>').join('');
  }
  function renderNet() {
    const c = net.cfg, aiOn = !!(NET && c.ai), ep = cur();
    $('#set-lk').checked = c.lookups; $('#set-lk-card').classList.toggle('on', c.lookups);
    $('#set-ai').checked = aiOn; $('#set-ai').disabled = !NET; $('#set-ai-card').classList.toggle('on', aiOn);
    $('#set-ai-body').hidden = !NET; $('#set-ai-web').hidden = !!NET;
    $$('#set-prov button').forEach(b => { const on = b.dataset.p === c.provider; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
    $('#set-presets').hidden = c.provider !== 'openai';
    $$('#set-presets button').forEach(b => b.classList.toggle('on', O.PRESETS[+b.dataset.i].baseURL === ep.baseURL));
    if (document.activeElement !== $('#set-base')) $('#set-base').value = ep.baseURL || '';
    if (document.activeElement !== $('#set-model')) $('#set-model').value = ep.model || '';
    $('#set-base').placeholder = c.provider === 'openai' ? T('https://api.example.com/v1（或点上面的服务商）') : 'https://api.anthropic.com';
    $('#set-model').placeholder = c.provider === 'openai' ? T('点「测试连接」列出可用模型') : 'claude-opus-5-5';
    fillModels();
    const k = net.keys[c.provider] || {}, local = c.provider === 'openai' && O.isLocalURL(ep.baseURL), st = $('#set-key-st');
    if (k.ok) { st.className = 'key-st ok'; st.textContent = T('密钥在钥匙串里 · 绑定 {host}', k); }
    else if (k.saved) { st.className = 'key-st warn'; st.textContent = T('钥匙串里的密钥绑定的是 {host}，与当前地址不同，请重新保存', k); }
    else if (local) { st.className = 'key-st ok'; st.textContent = T('本机服务，可以不填密钥'); }
    else { st.className = 'key-st'; st.textContent = T('还没有保存密钥'); }
    $('#set-key-del').disabled = !k.saved;
    // 打开后才出现的入口
    $('#m-lk').hidden = !c.lookups; $('#m-pc').hidden = !c.lookups;
    const ready = aiReady();
    $('#s-ai').hidden = !ready;
    $('#s-ai-model').textContent = ready ? ep.model : '';
    if (!ready && !draft.busy) $('#s-ai-run').hidden = true;
    syncExplain();
    $('#nav-net').hidden = !netOn();
    $('#foot-pulse').classList.toggle('online', netOn());
    $('#foot-txt').textContent = netOn() ? T('联网功能已打开') : T('离线运行');
    renderNetStat();
  }

  async function netFetch(req) {
    net.count++; renderNetStat();
    if (NET) return native('fetch', req);
    const r = await fetch(req.url, req.method === 'POST' ? { method: 'POST', body: new URLSearchParams(req.form) } : {});
    return { status: r.status, body: await r.text() };
  }
  // 模型请求：原生代码把流式回复按行送回（OCGOnline._chunk），结束时 postMessage 的回复里带上最后一批
  let aiSeq = 0;
  const aiStreams = new Map();
  O._chunk = (id, lines) => { const f = aiStreams.get(id); if (f) lines.forEach(f); };
  async function aiCall(kind, req, onLine, ctl) {
    const id = 'a' + (++aiSeq) + Date.now().toString(36);
    if (ctl) ctl.id = id;
    const sink = onLine || (() => {});
    aiStreams.set(id, sink);
    net.count++; renderNetStat();
    try {
      const r = await native('ai', { id, kind, body: req ? JSON.stringify(req.body) : '', beta: (req && req.beta) || '' });
      (r.lines || []).forEach(sink);
      return r;
    } finally { aiStreams.delete(id); }
  }
  function sumUsage(acc, u) {
    if (!u) return acc;
    acc.in += (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.prompt_tokens || 0);
    acc.cached += u.cache_read_input_tokens || 0;
    acc.out += (u.output_tokens || 0) + (u.completion_tokens || 0);
    return acc;
  }
  // 一次单轮对话，流式读完。ctl.onDelta(kind, state) 给界面看进度；ctl.id 用来停止
  async function chat(o, ctl) {
    const p = net.cfg.provider, cfg = Object.assign({}, cur());
    let req = O.chatRequest(p, cfg, o);
    for (let attempt = 0; ; attempt++) {
      const parser = O.streamParser(p);
      const r = await aiCall('chat', req, line => { const k = parser.push(line); if (k && ctl.onDelta) ctl.onDelta(k, parser.state); }, ctl);
      if (r.cancelled || ctl.stopped) { const e = new Error(T('已停止')); e.cancelled = true; throw e; }
      if (r.status !== 200) {
        // 有的兼容服务不认 max_tokens：去掉上限再试一次
        if (attempt === 0 && p === 'openai' && r.status === 400 && /max_(completion_)?tokens/i.test(r.body || '')) { req = O.chatRequest(p, cfg, Object.assign({}, o, { noLimit: true })); continue; }
        throw new Error(O.httpError(r.status, r.body));
      }
      const st = parser.finish();
      if (st.error) throw new Error(T('模型服务报错：{msg}', { msg: st.error.message || st.error.type || T('未知错误') }));
      if (st.stop === 'refusal') st.refusal = O.refusalText(st);
      if (st.stop === 'empty') throw new Error(T('模型没有返回内容'));
      return st;
    }
  }

  // 设置页
  function renderPresets() { $('#set-presets').innerHTML = O.PRESETS.map((p, i) => '<button type="button" class="chip" data-i="' + i + '">' + esc((isEN() && p.labelEn) || p.label) + '</button>').join(''); }
  renderPresets();
  $('#set-lk').addEventListener('change', e => { net.cfg.lookups = e.target.checked; saveNet(); });
  $('#set-ai').addEventListener('change', e => { net.cfg.ai = e.target.checked; saveNet(); });
  $('#set-prov').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || b.dataset.p === net.cfg.provider) return;
    net.cfg.provider = b.dataset.p; $('#set-test-st').textContent = ''; $('#set-key').value = '';
    saveNet();
  });
  $('#set-presets').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const p = O.PRESETS[+b.dataset.i];
    if (net.cfg.openai.baseURL !== p.baseURL) { net.cfg.openai = { baseURL: p.baseURL, model: '' }; net.models.openai = []; }
    $('#set-test-st').textContent = O.isLocalURL(p.baseURL) ? T('本机服务：先在终端里运行它，再点「测试连接」') : T('填好密钥后点「测试连接」，会列出可用模型');
    $('#set-test-st').className = 'tiny';
    saveNet();
  });
  // 地址与模型：离开输入框时校验并保存
  async function flushFields() {
    const base = O.validBaseURL($('#set-base').value), model = $('#set-model').value.trim(), ep = cur();
    if (base === null) { throw new Error(T('接口地址要用 https；只有本机（localhost）可以用 http')); }
    if (base === ep.baseURL && model === ep.model) return;
    ep.baseURL = base; ep.model = model;
    if (NET) applyState(await native('config.set', { config: net.cfg }));
    renderNet();
  }
  ['#set-base', '#set-model'].forEach(s => $(s).addEventListener('change', () => { flushFields().catch(e => { toast(errMsg(e), 'bad'); renderNet(); }); }));
  $('#set-key-save').addEventListener('click', async () => {
    const k = $('#set-key').value.trim();
    if (!k) { $('#set-key').focus(); return; }
    try {
      await flushFields();
      applyState(await native('key.set', { provider: net.cfg.provider, key: k }));
      $('#set-key').value = '';
      toast(T('密钥已存入钥匙串'));
    } catch (e) { toast(errMsg(e), 'bad'); }
    renderNet();
  });
  $('#set-key').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('#set-key-save').click(); } });
  $('#set-key-del').addEventListener('click', async () => {
    if (!confirm(T('从钥匙串删除这个密钥？'))) return;
    try { applyState(await native('key.delete', { provider: net.cfg.provider })); toast(T('已删除密钥')); } catch (e) { toast(errMsg(e), 'bad'); }
    renderNet();
  });
  $('#set-test').addEventListener('click', async () => {
    const out = $('#set-test-st'), btn = $('#set-test');
    out.className = 'tiny'; out.textContent = T('连接中…'); btn.disabled = true;
    try {
      await flushFields();
      if (!net.cfg.ai) throw new Error(T('先打开上面的「模型 API」开关'));
      if (!cur().baseURL) throw new Error(T('先填接口地址'));
      const p = net.cfg.provider, r = await aiCall('models', null);
      if (r.status === 200) {
        const ids = O.modelList(p, r);
        if (ids.length) net.models[p] = p === 'anthropic' ? Array.from(new Set(O.CLAUDE_MODELS.concat(ids))) : ids;
        if (!cur().model && ids.length) { cur().model = ids.includes(O.PROVIDERS.anthropic.model) ? O.PROVIDERS.anthropic.model : ids[0]; await saveNet(); }
        out.className = 'tiny ok'; out.textContent = ids.length ? T('连接成功 · {n} 个可用模型', { n: ids.length }) : T('连接成功');
      } else if ((r.status === 404 || r.status === 405) && cur().model) {
        // 没有“列模型”接口：发一条极短的对话试试
        const st = await chat({ system: T('只回复 OK。'), user: 'ping', effort: 'low', maxTokens: 64 }, {});
        out.className = 'tiny ok'; out.textContent = T('连接成功') + ' · ' + (st.model || cur().model);
      } else throw new Error(O.httpError(r.status, r.body));
      fillModels();
    } catch (e) { out.className = 'tiny bad'; out.textContent = errMsg(e); }
    finally { btn.disabled = false; renderNet(); }
  });
  onShow.settings = () => renderNet();

  // 分子工作台：按名称查结构、数据库核对
  let pc = { smi: '', data: undefined };
  function renderPc() {
    const box = $('#m-pc-body');
    if (!box || pc.data === undefined || pc.smi !== mol.smi || !mol.a) { if (box) box.innerHTML = '<p class="tiny" style="margin:8px 0 0">' + T('用数据库记录核对本地算出的分子式、分子量与描述符。') + '</p>'; return; }
    const d = pc.data, a = mol.a, ds = mol.d;
    if (!d) { box.innerHTML = '<p class="tiny" style="margin:10px 0 0">' + T('数据库中没有这个结构（离子、反应中间体或新化合物常查不到）。') + '</p>'; return; }
    const tag = (ok, t) => '<span class="m ' + (ok == null ? 'neutral' : ok ? 'ok' : 'bad') + '">' + esc(t) + '</span>';
    const fOk = O.sameFormula(d.formula, a.formula);
    const dmw = d.mw != null ? Math.abs(d.mw - a.molecularWeight) : null;
    const rows = [
      [T('分子式'), '<code>' + esc(d.formula) + '</code>' + tag(fOk, fOk ? T('一致') : T('本地 {v}', { v: a.formula }))],
      [T('分子量'), '<code>' + esc(d.mw) + '</code>' + (dmw == null ? '' : tag(dmw < 0.05, dmw < 0.05 ? T('一致') : 'Δ ' + dmw.toFixed(2)))],
      ['TPSA', '<code>' + esc(d.tpsa == null ? '—' : d.tpsa + ' Å²') + '</code>' + tag(null, T('本地 {v}', { v: ds.tpsa }))],
      ['HBD / HBA', '<code>' + esc(d.hbd + ' / ' + d.hba) + '</code>' + tag(null, T('本地 {v}', { v: ds.hbd + ' / ' + ds.hba }))],
      ['XLogP', '<code>' + esc(d.xlogp == null ? '—' : d.xlogp) + '</code>'],
      ['InChIKey', '<code>' + esc(d.inchiKey) + '</code>'],
    ];
    box.innerHTML = '<p class="pc-name"><a href="' + esc(d.url) + '">CID ' + esc(d.cid) + '</a> · ' + esc(d.name || T('没有 IUPAC 名')) + '</p><table>' + rows.map(r => '<tr><td>' + r[0] + '</td><td>' + r[1] + '</td></tr>').join('') + '</table><p class="tiny" style="margin:8px 0 0">' + T('TPSA 与氢键计数的算法不同，数值略有出入属正常。') + '</p>';
  }
  $('#m-pc-go').addEventListener('click', async () => {
    if (!mol.smi || !mol.a) { toast(T('先输入一个能解析的 SMILES'), 'bad'); return; }
    const btn = $('#m-pc-go'), s = mol.smi;
    btn.disabled = true; $('#m-pc-body').innerHTML = '<p class="tiny" style="margin:10px 0 0">' + T('正在查询数据库…') + '</p>';
    try { const d = O.parsePubchem(await netFetch(O.pubchemSmilesRequest(s))); pc = { smi: s, data: d }; renderPc(); }
    catch (e) { $('#m-pc-body').innerHTML = '<p class="tiny bad" style="margin:10px 0 0">' + esc(netErr(e)) + '</p>'; }
    finally { btn.disabled = false; }
  });
  $('#m-lk').addEventListener('submit', async e => {
    e.preventDefault();
    const name = $('#m-name').value.trim(), btn = $('#m-name-go');
    if (!name) { $('#m-name').focus(); return; }
    btn.disabled = true; btn.textContent = T('查找中…');
    try {
      const r = await O.nameToStructure(name, netFetch);
      if (!r || !r.smiles) { toast(T('没找到「{name}」，试试英文名或 IUPAC 名', { name }), 'bad'); return; }
      $('#m-smi').value = r.smiles; $('#m-hl').value = '';
      if (r.source === 'PubChem') pc = { smi: r.smiles, data: r };
      runMol();
      toast(T('已载入 {smiles}', r));
    } catch (err) { toast(netErr(err), 'bad'); }
    finally { btn.disabled = false; btn.textContent = T('查找'); }
  });

  // 机理工作室：AI 起草（起草 → 引擎核验 → 把失败项交回模型修改）
  const draft = { busy: false, ctl: null };
  const fmtK = n => n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n);
  const fmtT = ms => { const s = Math.round(ms / 1000); return s >= 60 ? T('{m} 分 {s} 秒', { m: Math.floor(s / 60), s: s % 60 }) : T('{s} 秒', { s }); };
  function logRow(cls, html, li) {
    li = li || $('#s-ai-log').appendChild(document.createElement('li'));
    li.className = cls;
    li.innerHTML = (cls === 'meta' ? '' : '<i>' + (cls === 'ok' ? '✓' : cls === 'bad' ? '✕' : cls === 'warn' ? '!' : '') + '</i>') + html;
    return li;
  }
  function setDraftBusy(on) {
    draft.busy = on;
    $('#s-ai-go').hidden = on; $('#s-ai-stop').hidden = !on; $('#s-ai-task').disabled = on;
  }
  $('#s-ai').addEventListener('submit', async e => {
    e.preventDefault();
    const task = $('#s-ai-task').value.trim();
    if (draft.busy) return;
    if (!task) { $('#s-ai-task').focus(); return; }
    if (!aiReady()) { toast(T('模型 API 还没设置好：{why}', { why: aiMissing() }), 'bad'); go('settings'); return; }
    const ctl = draft.ctl = { id: null, stopped: false };
    setDraftBusy(true);
    $('#s-ai-log').innerHTML = ''; $('#s-ai-think').textContent = ''; $('#s-ai-run').hidden = false;
    const t0 = Date.now(), usage = { in: 0, out: 0, cached: 0 }, models = new Set();
    const system = O.draftSystem(DATA.aiGuide, [DATA.demos[0], byId['fischer-esterification']].filter(x => x && x.spec).map(x => tx(x, 'spec')));
    let row = null, fellBack = false;
    const head = r => '<b>' + T('第 {n} 轮', { n: r }) + '</b>';
    try {
      const res = await O.draftLoop({
        task, rounds: 3,
        verify: spec => L.verifyMechanism(spec, { includeScene: true }),
        ask: async (user, r) => {
          ctl.onDelta = (k, st) => {
            if (k === 'thinking') $('#s-ai-think').textContent = st.thinking.slice(-280).replace(/\s+/g, ' ');
            else if (k === 'text' && row) logRow('run', head(r) + '<span>' + T('正在写规格 · {n} 字', { n: fmtK(st.text.length) }) + '</span>', row);
            else if (k === 'fallback') fellBack = true;
          };
          const st = await chat({ system, user, effort: 'high', maxTokens: 32000 }, ctl);
          sumUsage(usage, st.usage); if (st.model) models.add(st.model); if (st.fallback) fellBack = true;
          $('#s-ai-think').textContent = '';
          return st;
        },
        onEvent: ev => {
          if (ev.type === 'round') row = logRow('run', head(ev.round) + '<span>' + (ev.fixing ? T('把核验报告交回模型修改…') : T('起草规格…')) + '</span>');
          else if (ev.type === 'parse-error') logRow('warn', head(ev.round) + '<span>' + esc(ev.truncated ? T('回复被截断，没解析出规格 JSON（{error}）', ev) : T('没解析出规格 JSON（{error}）', ev)) + '</span>', row);
          else if (ev.type === 'verified') {
            const s = ev.report.summary;
            logRow(ev.report.ok ? 'ok' : 'bad', head(ev.round) + '<span>' + (ev.report.ok ? T('核验 {passed}/{total} · 全部通过', s) : T('核验 {passed}/{total} · {errors} 处错误', s)) + '</span>', row);
            $('#s-sample').value = ''; studio.loaded = true;
            loadSpec(ev.text, safeName(ev.spec.id || 'ai-draft') + '.json');
          }
        },
      });
      if (res.ok) { logRow('ok', '<b>' + T('完成') + '</b><span>' + T('规格核验通过，已载入编辑器，可以直接导出。') + '</span>'); toast(T('AI 起草的规格核验通过')); }
      else if (res.spec) logRow('warn', '<b>' + T('还差一点') + '</b><span>' + T('三轮后仍有 {errors} 处错误。可以手动改，或把描述写得更具体后再试。', res.report.summary) + '</span>');
      else logRow('bad', '<b>' + T('失败') + '</b><span>' + T('没拿到可用的规格。') + '</span>');
    } catch (err) {
      const msg = err.cancelled ? T('已停止') : errMsg(err);
      if (row && row.className === 'run') logRow(err.cancelled ? 'warn' : 'bad', '<b>' + (err.cancelled ? T('已停止') : T('出错')) + '</b><span>' + esc(msg) + '</span>', row);
      else logRow(err.cancelled ? 'warn' : 'bad', '<b>' + (err.cancelled ? T('已停止') : T('出错')) + '</b><span>' + esc(msg) + '</span>');
    } finally {
      setDraftBusy(false);
      $('#s-ai-think').textContent = '';
      const u = { in: fmtK(usage.in), out: fmtK(usage.out), cached: fmtK(usage.cached) };
      const tokens = !(usage.in || usage.out) ? '' : usage.cached ? T('输入 {in}（缓存 {cached}）/ 输出 {out} tokens', u) : T('输入 {in} / 输出 {out} tokens', u);
      logRow('meta', esc([T('用时 {t}', { t: fmtT(Date.now() - t0) }), tokens, Array.from(models).join(SEP()) || cur().model, fellBack ? T('部分由后备模型完成') : ''].filter(Boolean).join(' · ')));
    }
  });
  $('#s-ai-stop').addEventListener('click', () => {
    const c = draft.ctl; if (!c) return;
    c.stopped = true;
    if (c.id) native('ai.cancel', { id: c.id }).catch(() => {});
  });

  // 机理工作室：讲解当前这一步
  const explain = { busy: false, cache: new Map() };
  function explainKey() {
    const f = studio.spec && studio.spec.frames;
    return f ? JSON.stringify([studio.spec.title, f[studio.i], f[studio.i + 1] || null, net.cfg.provider, cur().model, I18.lang]) : '';
  }
  function syncExplain() {
    const ok = aiReady() && studio.report && studio.report.frames.length > 0;
    $('#s-ex').hidden = !ok;
    if (!ok || explain.busy) return;
    const hit = explain.cache.get(explainKey()), box = $('#s-ex-body');
    box.hidden = !hit; box.innerHTML = hit || '';
  }
  $('#s-ex-go').addEventListener('click', async () => {
    if (explain.busy || !studio.spec || !studio.report) return;
    const key = explainKey(), i = studio.i, spec = studio.spec, rep = studio.report, btn = $('#s-ex-go'), box = $('#s-ex-body');
    explain.busy = true; btn.disabled = true;
    box.hidden = false; box.innerHTML = '<p class="tiny" style="margin:0">' + T('正在请模型讲解第 {n} 帧…', { n: i + 1 }) + '</p>';
    try {
      const st = await chat({ system: O.explainSystem(), user: O.explainUser(spec, rep, i), effort: 'medium', maxTokens: 8000 }, {
        onDelta: (k, s) => { if (k === 'text' && explainKey() === key) box.innerHTML = O.miniMarkdown(s.text, esc); },
      });
      if (st.refusal) throw new Error(st.refusal);
      const html = O.miniMarkdown(st.text, esc) + '<span class="tiny">' + esc([st.model || cur().model, T('模型生成，仅供参考'), st.stop === 'length' ? T('回复被截断') : ''].filter(Boolean).join(' · ')) + '</span>';
      explain.cache.set(key, html);
      if (explainKey() === key) box.innerHTML = html;
    } catch (e) {
      if (explainKey() === key) box.innerHTML = '<p style="margin:0;color:var(--bad)">' + esc(errMsg(e)) + '</p>';
    } finally { explain.busy = false; btn.disabled = false; }
  });

  // ── 命令面板 ──
  const palItemsAll = () => [].concat(
    [['home', I.home], ['library', I.hex], ['practice', I.practice], ['molecule', I.atom], ['reaction', I.rxn], ['studio', I.arrow], ['settings', I.globe], ['about', I.info]].map(v => ({ group: T('前往'), label: TITLES[v[0]]()[0], icon: v[1], kw: v[0], run: () => go(v[0]) })),
    DATA.topics.map(t => ({ group: T('专题'), label: tx(t, 'title'), hint: tx(t, 'short'), icon: I.hex, kw: [t.title, t.short, t.subtitle, t.keywords, t.kind, enText(t)].join(' '), run: () => go('topic/' + t.id) })),
    ['zh', 'en', 'auto'].map(p => ({ group: T('语言'), label: I18.NAMES[p] || T('跟随系统'), hint: p === langPref ? '✓' : '', icon: I.globe, kw: 'language ' + p, run: () => setLang(p) })),
    MEX.map(e => ({ group: T('示例分子'), label: T(e[0]), hint: e[1], icon: I.atom, kw: e[0] + ' ' + e[1], run: () => { $('#m-smi').value = e[1]; $('#m-hl').value = /:\d/.test(e[1]) ? '1:purple,4:teal' : ''; molDirty = true; go('molecule'); } })),
    samples.map(s => ({ group: T('在工作室打开'), label: s.label, icon: I.arrow, kw: s.key, run: () => { studio.loaded = true; go('studio'); loadSample(s.key); } }))
  );
  let PAL = [], palSel = 0, palItems = [];
  function openPalette() {
    PAL = palItemsAll();
    $('#palette').hidden = false;
    $('#pal-q').value = '';
    renderPalette();
    setTimeout(() => $('#pal-q').focus(), 0);
  }
  function closePalette() { $('#palette').hidden = true; }
  function renderPalette() {
    const q = $('#pal-q').value.trim().toLowerCase();
    palItems = PAL.filter(p => !q || q.split(/\s+/).every(w => (p.label + ' ' + (p.hint || '') + ' ' + (p.kw || '') + ' ' + p.group).toLowerCase().includes(w))).slice(0, 40);
    palSel = Math.min(palSel, Math.max(0, palItems.length - 1));
    if (!q) palSel = 0;
    let html = '', last = '';
    palItems.forEach((p, i) => {
      if (p.group !== last) { html += '<div class="pal-h">' + esc(p.group) + '</div>'; last = p.group; }
      html += '<button type="button" class="pal-item' + (i === palSel ? ' on' : '') + '" data-i="' + i + '" role="option" aria-selected="' + (i === palSel) + '">' + p.icon + '<span>' + esc(p.label) + '</span>' + (p.hint ? '<small>' + esc(p.hint) + '</small>' : '') + '</button>';
    });
    $('#pal-list').innerHTML = html || '<p class="empty">' + T('没有结果') + '</p>';
    const on = $('#pal-list .on'); if (on) on.scrollIntoView({ block: 'nearest' });
  }
  $('#pal-q').addEventListener('input', () => { palSel = 0; renderPalette(); });
  $('#pal-q').addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); palSel = (palSel + (e.key === 'ArrowDown' ? 1 : -1) + palItems.length) % Math.max(1, palItems.length); renderPalette(); }
    else if (e.key === 'Enter') { e.preventDefault(); const p = palItems[palSel]; if (p) { closePalette(); p.run(); } }
    else if (e.key === 'Escape') closePalette();
  });
  $('#pal-list').addEventListener('click', e => { const b = e.target.closest('.pal-item'); if (b) { closePalette(); palItems[+b.dataset.i].run(); } });
  $('#palette').addEventListener('mousedown', e => { if (e.target.id === 'palette') closePalette(); });

  document.addEventListener('keydown', e => {
    if ($('#rs-dialog').open) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); if ($('#palette').hidden) openPalette(); else closePalette(); return; }
    if (e.key === 'Escape' && !$('#palette').hidden) { closePalette(); return; }
    const tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    if (current === 'studio' && studio.report && studio.report.frames.length && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      e.preventDefault();
      studio.i = (studio.i + (e.key === 'ArrowRight' ? 1 : -1) + studio.report.frames.length) % studio.report.frames.length;
      showFrame();
    }
  });

  // ── 切换语言 ──
  // macOS：选择交给外壳保存（菜单跟着变），外壳再回调 OCG.applyLang；网页版直接换
  function setLang(pref) {
    if (bridge) { bridge.postMessage({ type: 'lang', pref }); return; }
    try { if (pref === 'auto') localStorage.removeItem('ocg.lang'); else localStorage.setItem('ocg.lang', pref); } catch (e) { /* 本地存储不可用 */ }
    relang(pref, I18.resolve(pref, navigator.language));
  }
  function relang(pref, lang) {
    langPref = pref;
    if (lang === I18.lang) return;
    I18.set(lang);
    applyLang();
    renderHome(); renderLib(); renderChips(); renderSamples(); renderPresets(); buildStage();
    if (molShown) runMol();
    if (rxDone) { runRx(true); runCmp(); }
    relangStudio();
    practice?.setLang(I18.lang);
    renderNet();
    relanging = true; try { route(); } finally { relanging = false; }
    if (!$('#palette').hidden) { PAL = palItemsAll(); renderPalette(); }
  }
  $('#lang-btn').addEventListener('click', () => setLang(isEN() ? 'zh' : 'en'));

  // ── 给 macOS 外壳调用 ──
  window.OCG = {
    go,
    applyLang: relang,
    palette: openPalette,
    toast,
    openSpec(text, name) { go('studio'); studio.loaded = true; $('#s-sample').value = ''; loadSpec(text, name); },
    saved(name) { toast(T('已保存 {name}', { name })); },
  };

  renderNet();
  loadNet();
  route();
  const idle = window.requestIdleCallback || (f => setTimeout(f, 60));
  idle(buildStage);
})();
