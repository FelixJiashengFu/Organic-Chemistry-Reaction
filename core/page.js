// 机理规格 + 核验结果 → 单文件 HTML（无任何在线资源，浅色 / 深色自适应，可离线打开）。
import { verifyMechanism, svgHasBadNumbers, LAYERS } from './mechanism.js';

const escHtml = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// 说明文字：转义后只放行 **粗体**、`代码` 和换行
const rich = s => escHtml(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`(.+?)`/g, '<code>$1</code>').replace(/\n/g, '<br>');
const safeUrl = u => (/^https?:\/\//i.test(String(u || '')) ? escHtml(u) : '');

const CSS = `
:root{--paper:#f6f5f1;--surface:#fff;--surface-2:#efede7;--ink:#1c1e22;--ink-soft:#5c6068;--rule:#dbd7cc;--accent:#c23b28;--wash:#f6e3de;--link:#2a66ad;--arrow:#e24b4a;--ok:#1f7a4d;--warn:#a5640b;--bad:#c23b28;
--p-fill:#eeedfe;--p-line:#534ab7;--t-fill:#e1f5ee;--t-line:#0f6e56;--a-fill:#fdf1d8;--a-line:#a5640b;--b-fill:#e3eefc;--b-line:#2a66ad;
--display:"Songti SC","Noto Serif CJK SC","Source Han Serif SC",Georgia,"Times New Roman","STSong","SimSun",serif;
--body:"PingFang SC","Microsoft YaHei","Noto Sans CJK SC","Hiragino Sans GB",system-ui,-apple-system,"Segoe UI",sans-serif;
--mono:ui-monospace,SFMono-Regular,"Cascadia Mono",Consolas,"Liberation Mono",Menlo,monospace;color-scheme:light}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]){--paper:#111316;--surface:#181b20;--surface-2:#1f2329;--ink:#e9e7e2;--ink-soft:#9ca1a9;--rule:#2c3138;--accent:#ff7b62;--wash:#2f1a16;--link:#6ea8ff;--arrow:#ff6b66;--ok:#5dcaa5;--warn:#f0b45a;--bad:#ff7b62;
--p-fill:#3c3489;--p-line:#afa9ec;--t-fill:#085041;--t-line:#5dcaa5;--a-fill:#4a3510;--a-line:#f0b45a;--b-fill:#173459;--b-line:#6ea8ff;color-scheme:dark}}
*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink);font-family:var(--body);font-size:15px;line-height:1.75;-webkit-font-smoothing:antialiased}
.wrap{max-width:960px;margin:0 auto;padding-inline:16px}
header{padding-block:44px 28px;border-bottom:1px solid var(--rule)}
.brand{font-family:var(--mono);font-size:11.5px;letter-spacing:.16em;color:var(--accent);margin:0 0 22px}
.brand a{color:inherit;text-decoration:none}
h1{font-family:var(--display);font-weight:600;font-size:clamp(26px,5.5vw,42px);line-height:1.2;margin:0 0 10px;text-wrap:balance}
.en{color:var(--ink-soft);font-size:14px;margin:0 0 14px}
header p.sum{color:var(--ink-soft);max-width:66ch;margin:0}
.badge{display:inline-flex;gap:8px;align-items:center;font-family:var(--mono);font-size:11.5px;border:1px solid var(--rule);background:var(--surface);border-radius:999px;padding:3px 12px;margin-top:18px}
.badge.ok{color:var(--ok)}.badge.bad{color:var(--bad)}
.cdx{display:inline-flex;margin:18px 0 0 8px;font-family:var(--mono);font-size:11.5px;border:1px solid var(--rule);background:var(--surface);border-radius:999px;padding:3px 12px;color:var(--ink);text-decoration:none}.cdx:hover{border-color:var(--ink-soft)}
main{padding-block:26px 10px}
h2{font-family:var(--display);font-weight:600;font-size:22px;margin:40px 0 12px}
.viewer{background:var(--surface);border:1px solid var(--rule);border-radius:8px;overflow:hidden}
.bar{display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:10px 12px;border-bottom:1px solid var(--rule);background:var(--surface-2)}
.bar button{font:inherit;font-size:13px;border:1px solid var(--rule);background:var(--surface);color:var(--ink);border-radius:6px;padding:4px 12px;cursor:pointer;min-height:32px}
.bar button[aria-current=step]{border-color:var(--accent);color:var(--accent);font-weight:600}
.bar button:focus-visible{outline:2px solid var(--link);outline-offset:2px}
.bar .sp{flex:1}
.pills{display:flex;flex-wrap:wrap;gap:4px}
.pills button{min-width:32px;padding:4px 8px}
.frame{padding:18px 20px 22px;border-top:1px solid var(--rule)}
.frame:first-of-type{border-top:0}
.js .frame{display:none;border-top:0}.js .frame.on{display:block}
.ft{display:flex;flex-wrap:wrap;gap:10px;align-items:baseline;margin:0 0 6px}
.ft h3{font-family:var(--display);font-size:19px;font-weight:600;margin:0}
.tag{font-family:var(--mono);font-size:10.5px;letter-spacing:.04em;color:var(--accent);background:var(--wash);padding:2px 8px;border-radius:4px}
.fig{overflow-x:auto;padding:8px 0;text-align:center}
.fig svg{max-width:100%;height:auto}
.cap{margin:6px 0 0;max-width:72ch}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin:12px 0 0;padding:0;list-style:none}
.chips li{font-size:12px;font-family:var(--mono);background:var(--surface-2);border:1px solid var(--rule);border-radius:4px;padding:1px 8px}
.chips li.hid{border-style:dashed}
details.chk{margin-top:12px;font-size:13px}
details.chk summary{cursor:pointer;color:var(--ink-soft)}
ul.cl{list-style:none;padding:0;margin:8px 0 0}
ul.cl li{padding:3px 0 3px 24px;position:relative;border-bottom:1px dashed var(--rule)}
ul.cl li::before{position:absolute;left:4px;font-weight:700}
ul.cl li.pass::before{content:"✓";color:var(--ok)}ul.cl li.error::before{content:"✗";color:var(--bad)}ul.cl li.warning::before{content:"!";color:var(--warn)}ul.cl li.skipped::before{content:"–";color:var(--ink-soft)}
ul.cl b{font-weight:600}
table{border-collapse:collapse;width:100%;font-size:13.5px;background:var(--surface)}
th,td{border:1px solid var(--rule);padding:6px 10px;text-align:left;vertical-align:top}
th{background:var(--surface-2);font-weight:600}
.tw{overflow-x:auto}
.legend{display:flex;flex-wrap:wrap;gap:8px;margin:14px 0 0;padding:0;list-style:none;font-size:12.5px;color:var(--ink-soft)}
.legend li{display:inline-flex;gap:6px;align-items:center}
.sw{display:inline-block;width:12px;height:12px;border-radius:50%;background:var(--p-fill);border:1px solid var(--p-line)}
.sa{display:inline-block;width:20px;border-top:2px solid var(--arrow)}
.legend svg{display:block}
code{font-family:var(--mono);font-size:.9em;background:var(--surface-2);padding:0 4px;border-radius:3px}
ol.refs{padding-left:22px;font-size:13.5px;overflow-wrap:anywhere}
a{color:var(--link)}
footer{border-top:1px solid var(--rule);margin-top:44px;padding-block:20px 44px;font-size:12px;color:var(--ink-soft)}
@media screen{
:root{--paper:#e7f4ff;--surface:#fafdffdd;--surface-2:#edf7ffbf;--ink:#0a2545;--ink-soft:#3a5873;--rule:#5c91c137;--accent:#005ac9;--link:#005ac9;--wash:#d9eaff;--display:var(--body)}
@media(prefers-color-scheme:dark){:root:not([data-theme=light]){--paper:#071b32;--surface:#102d49e3;--surface-2:#103454c7;--ink:#f1faff;--ink-soft:#bdd5eb;--rule:#bbdefb38;--accent:#8bcfff;--wash:#103c61}}
body{background:radial-gradient(ellipse at 97% 18%,#3eead839,transparent 47%),radial-gradient(ellipse at 5% 57%,#2799ff32,transparent 60%),var(--paper);background-attachment:fixed}
header{padding-block:32px 18px;border:none}
.brand{font:600 13px var(--body);letter-spacing:0;margin-bottom:16px}
.viewer,.badge,.cdx,.bar button{box-shadow:inset 0 1px 2px #ffffff9e,0 6px 24px -9px #13538532;backdrop-filter:blur(20px) saturate(140%);-webkit-backdrop-filter:blur(20px) saturate(140%)}
.viewer{border-radius:24px}
.bar{padding:12px 18px}
.bar button,.tag,.chips li{border-radius:99px}
.bar button[aria-current=step]{background:#0069df;color:white}
.frame{padding:22px}
.fig{padding:16px 0}
@media(max-width:560px){.frame,.bar{padding:12px}}
}
@media print{.bar{display:none}.js .frame{display:block;break-inside:avoid}}
`;

const APP = `
(function(){
  document.documentElement.classList.add('js');
  var fs=[].slice.call(document.querySelectorAll('.frame')),pills=[].slice.call(document.querySelectorAll('.pills button')),n=fs.length,i=0;
  var cnt=document.getElementById('cnt');
  function go(k){i=Math.max(0,Math.min(n-1,k));fs.forEach(function(f,j){f.classList.toggle('on',j===i)});pills.forEach(function(p,j){if(j===i)p.setAttribute('aria-current','step');else p.removeAttribute('aria-current')});if(cnt)cnt.textContent=(i+1)+' / '+n;try{history.replaceState(null,'','#s'+(i+1))}catch(e){}}
  document.getElementById('prev').onclick=function(){go(i-1)};
  document.getElementById('next').onclick=function(){go(i+1)};
  pills.forEach(function(p,j){p.onclick=function(){go(j)}});
  document.addEventListener('keydown',function(e){if(e.target.closest&&e.target.closest('input,textarea'))return;if(e.key==='ArrowRight')go(i+1);if(e.key==='ArrowLeft')go(i-1)});
  var m=location.hash.match(/^#s(\\d+)$/);go(m?+m[1]-1:0);
})();
`;

// 原生单选框控制全部帧，禁用脚本时也能切换。每幅图只存一次，独立的 <img> 隔离各帧同名的 SVG 箭头标记。
const NVK_CSS = `
.view-mode{position:absolute;width:1px;height:1px;clip-path:inset(50%);overflow:hidden}
.modes{display:inline-flex;align-items:center;margin-right:8px;font-size:13px}
.modes label{padding:4px 12px;min-height:32px;background:var(--surface);color:var(--ink-soft);border:1px solid var(--rule);border-radius:6px 0 0 6px;cursor:pointer}
.modes label+label{border-radius:0 6px 6px 0;margin-left:-1px}
#view-ocg:checked~.bar [for=view-ocg],#view-nvkchem:checked~.bar [for=view-nvkchem]{position:relative;color:var(--accent);border-color:currentColor;background:var(--wash);font-weight:600}
#view-ocg:focus-visible~.bar [for=view-ocg],#view-nvkchem:focus-visible~.bar [for=view-nvkchem]{outline:2px solid var(--link);outline-offset:2px}
.nvk-fig,#view-nvkchem:checked~.frame .fig>svg{display:none}
#view-nvkchem:checked~.frame .nvk-fig{display:block}
.nvk-fig img{display:block;max-width:100%;height:auto;margin:0 auto 6px;border-radius:6px;background:#fff}
.nvk-fig a,.nvk-fig p{font-size:13px}.nvk-fig p{margin:4px 0 0;color:var(--warn)}
@media(max-width:580px){
  .modes{margin:0 auto 0 0}
  .bar .pills{order:1;flex-basis:100%;margin-top:4px}
  .bar .sp{display:none}
  .bar #prev,.bar #next{padding-inline:9px}
}
@media print{.nvk-fig a{display:none}}
`;
const NVK_INPUTS = `<input class="view-mode" type="radio" name="view" id="view-ocg" checked>
<input class="view-mode" type="radio" name="view" id="view-nvkchem">
`;
const NVK_MODES = '<div class="modes"><label for="view-ocg">标准</label><label for="view-nvkchem">精绘</label></div>';
const NVK_DOWNLOAD = `
if (/(?:^\\?|&)view=nvkchem(?:&|$)/.test(location.search)) document.getElementById('view-nvkchem').checked=true;
document.querySelectorAll('.nvk-fig a').forEach(function(link){
  link.href=link.previousElementSibling.src;
  link.hidden=false;
});
`;

function nvkFigure(svg, id, i, title, warning) {
  // 仅接收 NVKChem 的静态矢量图。下载后 SVG 可独立打开，不允许脚本或外部资源。
  const xml = typeof svg === 'string' ? svg.trim().replace(/^<\?xml\s+[^?]*\?>\s*/, '') : '';
  const root = /^<svg\b[^>]*\sxmlns=["']http:\/\/www\.w3\.org\/2000\/svg["'][^>]*>[\s\S]+<\/svg>$/;
  const badTag = /<(?!\/?(?:svg|g|defs|filter|feDropShadow|path|marker|circle|rect|line|ellipse|polygon|polyline|text|tspan|title|desc)(?=[\s/>]))/;
  const badAttr = /<[^>]*(?:\s(?:on\w+|style|[\w:.-]*href)\s*=|url\((?!#)|\b(?:nan|inf)\b)/i;
  if (!root.test(xml) || svgHasBadNumbers(xml) || badTag.test(xml) || badAttr.test(xml)) {
    throw new Error(`第 ${i + 1} 帧的 NVKChem SVG 无效或含非静态内容`);
  }
  const name = String(id || '').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'mechanism';
  const width = xml.match(/^<svg\b[^>]*\swidth="([\d.]+)"/);
  const size = width && Number.isFinite(+width[1]) ? ` width="${Math.round(+width[1] * 1.4)}"` : '';
  return `<div class="nvk-fig"><img${size} alt="精绘 · 第 ${i + 1} 帧 · ${escHtml(title)}" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}">
<a hidden download="${name}-detail-${i + 1}.svg">下载本帧 SVG</a>${warning ? `<p>${escHtml(String(warning).replace(/NVKChem/gi, '精绘'))}</p>` : ''}</div>`;
}

// 图例：画了单电子箭头的机理才列出鱼钩；画法与 svg.js 一致（半边倒钩，单电子转移是虚线）
const fishhook = dash => `<svg width="24" height="10" viewBox="0 0 24 10" aria-hidden="true"><path d="M1 8 Q12 1 22 6"${dash ? ' stroke-dasharray="4 3"' : ''} style="fill:none;stroke:var(--arrow);stroke-width:1.6"/><polygon points="22,6 15.2,0.2 16.6,3.4" style="fill:var(--arrow)"/></svg>`;
function arrowLegend(spec) {
  const arrows = (Array.isArray(spec.frames) ? spec.frames : []).flatMap(f => (f && Array.isArray(f.arrows) ? f.arrows : [])).filter(Boolean);
  const single = arrows.filter(a => a.kind === 'single');
  const item = (icon, text) => `<li>${icon}${text}</li>`;
  return (single.length < arrows.length || !arrows.length ? item('<span class="sa"></span>', '弯箭头：一对电子的流向') : '')
    + (single.some(a => a.transfer !== true) ? item(fishhook(false), '半边箭头（鱼钩）：一个电子的流向') : '')
    + (single.some(a => a.transfer === true) ? item(fishhook(true), '虚线鱼钩：单电子转移，不成键') : '');
}

// 页面自己再查一遍要嵌进去的图：报告可能是外部传进来的（opts.report），不能只信 report.ok
function pageProblems(spec, report) {
  const out = [];
  const n = Array.isArray(spec && spec.frames) ? spec.frames.length : 0;
  if (!Array.isArray(report.frames) || report.frames.length !== n) out.push(`核验报告有 ${Array.isArray(report.frames) ? report.frames.length : 0} 帧，规格有 ${n} 帧，对不上`);
  (report.frames || []).forEach((fr, i) => {
    if (fr.error) out.push(`第 ${i + 1} 帧绘制失败：${fr.error}`);
    else if (!fr.svg) out.push(`第 ${i + 1} 帧没有图`);
    else if (svgHasBadNumbers(fr.svg)) out.push(`第 ${i + 1} 帧的图形坐标出现 NaN / Infinity`);
  });
  return out;
}

// 文本 → base64（浏览器与 Node 都有 btoa；先按 UTF-8 编成字节）
function b64(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function buildPage(spec, opts = {}) {
  const report = opts.report || verifyMechanism(spec);
  const s = report.summary;
  const problems = pageProblems(spec, report);
  const passed = !!report.ok && !problems.length;
  const { nvkchem, nvkchemWarnings = [] } = opts;
  if (nvkchem !== undefined) {
    if (!passed || !report.frames.length) throw new Error('机理核验通过后才能嵌入 NVKChem 图');
    if (!Array.isArray(nvkchem) || nvkchem.length !== report.frames.length) throw new Error('NVKChem SVG 数量必须与机理帧数一致');
    if (!Array.isArray(nvkchemWarnings) || (nvkchemWarnings.length && nvkchemWarnings.length !== nvkchem.length)) throw new Error('NVKChem 提醒数量必须与机理帧数一致');
  }
  const byFrame = i => report.checks.filter(c => c.frame === i);
  const frames = report.frames.map((fr, i) => {
    const f = (spec.frames && spec.frames[i]) || {}, layer = f.layer || 'schematic';
    const chips = (fr.species || []).map(sp => `<li title="${escHtml(sp.label)}">${escHtml(sp.id)} · ${escHtml(sp.display)}</li>`).join('') +
      (fr.hidden || []).map(h => `<li class="hid" title="未画出，参与守恒">${escHtml(h.label || '未画出')} · ${escHtml(h.display)}</li>`).join('');
    const cl = byFrame(i).map(c => `<li class="${c.ok ? 'pass' : c.level}"><b>${escHtml(c.name)}</b>：${escHtml(c.detail)}</li>`).join('');
    return `<section class="frame" id="frame-${i + 1}" aria-label="${escHtml(fr.title)}">
<div class="ft"><h3>${i + 1}. ${escHtml(fr.title)}</h3><span class="tag">${escHtml(LAYERS[layer] || layer)}</span></div>
<div class="fig">${fr.svg && !fr.error && !svgHasBadNumbers(fr.svg) ? fr.svg : `<p>绘制失败：${escHtml(fr.error || '图形坐标无效')}</p>`}${nvkchem ? nvkFigure(nvkchem[i], spec.id, i, fr.title, nvkchemWarnings[i]) : ''}</div>
${f.caption ? `<p class="cap">${rich(f.caption)}</p>` : ''}
<ul class="chips">${chips}</ul>
${cl ? `<details class="chk"><summary>本帧核验（${byFrame(i).filter(c => c.ok).length} / ${byFrame(i).length}${byFrame(i).some(c => c.level === 'skipped') ? `，跳过 ${byFrame(i).filter(c => c.level === 'skipped').length} 项` : ''}）</summary><ul class="cl">${cl}</ul></details>` : ''}
</section>`;
  }).join('\n');
  const pills = report.frames.map((fr, i) => `<button type="button" title="${escHtml(fr.title)}">${i + 1}</button>`).join('');
  const gl = (spec.glossary || []).length ? `<h2>术语表 Glossary</h2><div class="tw"><table><thead><tr><th>中文</th><th>English</th><th>说明</th></tr></thead><tbody>${spec.glossary.map(g => `<tr><td>${escHtml(g.zh)}</td><td>${escHtml(g.en)}</td><td>${rich(g.note || '')}</td></tr>`).join('')}</tbody></table></div>` : '';
  const refs = (spec.references || []).length ? `<h2>参考文献</h2><ol class="refs">${spec.references.map(r => {
    const t = typeof r === 'string' ? { text: r } : r, u = safeUrl(t.url);
    return `<li>${escHtml(t.text)}${u ? ` <a href="${u}" rel="noopener">${u}</a>` : ''}</li>`;
  }).join('')}</ol>` : '';
  const allChecks = report.checks;
  const pageBad = problems.length ? `<p><b style="color:var(--bad)">页面检查未通过：</b>${problems.map(escHtml).join('；')}</p>` : '';
  const table = `<h2>核验汇总</h2><p>${s.passed} / ${s.total} 项通过${s.errors ? `，<b style="color:var(--bad)">${s.errors} 项错误</b>` : ''}${s.warnings ? `，${s.warnings} 项提醒` : ''}${s.skipped ? `，<b style="color:var(--warn)">${s.skipped} 项没有核对</b>（见表中标 – 的条目）` : ''}。每个结构都由脚本从同一份数据重新读取：逐原子算非键电子与价层、补齐隐含氢算分子式、核对相邻两帧的元素 / 电荷 / 电子守恒，并按弯箭头推算下一帧键级的增减和电子落在哪个原子上，没有编号的部分也逐块比对（只读分子图，不受版面翻转 / 旋转影响）。${report.coverage?.stereo === 'not_checked' ? '构型（SMILES 里的 @ 与 / \\ 标记）不在核验范围内。' : ''}</p>${pageBad}
<div class="tw"><table><thead><tr><th>帧</th><th>项目</th><th>结果</th></tr></thead><tbody>${allChecks.map(c => `<tr><td>${c.frame == null ? '—' : c.frame + 1}</td><td>${escHtml(c.name)}</td><td style="color:var(${c.ok ? '--ok' : c.level === 'warning' ? '--warn' : c.level === 'skipped' ? '--ink-soft' : '--bad'})">${c.ok ? '✓' : c.level === 'warning' ? '!' : c.level === 'skipped' ? '–' : '✗'} ${escHtml(c.detail)}</td></tr>`).join('')}</tbody></table></div>`;
  const data = JSON.stringify({ spec, ok: passed, summary: s, checks: report.checks, ...(report.coverage && { coverage: report.coverage }), pageProblems: problems }).replace(/</g, '\\u003c');
  const home = opts.homeUrl ? `<a href="${escHtml(opts.homeUrl)}">ORGANIC CHEMISTRY GRAPH</a>` : 'ORGANIC CHEMISTRY GRAPH';
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<meta name="generator" content="organic-chemistry-graph">
<meta name="description" content="${escHtml(spec.summary || spec.title)}">
<title>${escHtml(spec.title)}｜有机化学图解</title>
<style>${CSS}${nvkchem ? NVK_CSS : ''}</style>
</head>
<body>
<header><div class="wrap">
<p class="brand">${home}</p>
<h1>${escHtml(spec.title)}</h1>
${spec.title_en ? `<p class="en">${escHtml(spec.title_en)}</p>` : ''}
${spec.summary ? `<p class="sum">${rich(spec.summary)}</p>` : ''}
<span class="badge ${passed ? 'ok' : 'bad'}">${passed ? '✓ 核验通过' : '✗ 核验未通过'} · ${s.passed}/${s.total}${s.skipped ? ` · 跳过 ${s.skipped} 项` : ''}</span>${typeof opts.cdxml === 'string' && passed ? `<a class="cdx" download="${escHtml(String(spec.id || 'mechanism').replace(/[^\w.-]+/g, '-'))}.cdxml" href="data:chemical/x-cdxml;base64,${b64(opts.cdxml)}" title="全部帧的结构、弯箭头、孤对与电荷，可在结构画布中继续编辑">⬇ CDXML</a>` : ''}
<ul class="legend">${arrowLegend(spec)}<li><span class="sw"></span>彩色圈：被追踪的原子（原子映射号）</li><li>⊕ ⊖ 形式电荷 · 成对小点 = 孤对电子 · 单点 = 单电子</li></ul>
</div></header>
<main class="wrap">
<div class="viewer">
${nvkchem ? NVK_INPUTS : ''}<div class="bar">${nvkchem ? NVK_MODES : ''}<button type="button" id="prev" aria-label="上一帧">←</button><div class="pills">${pills}</div><span class="sp"></span><span id="cnt" style="font-family:var(--mono);font-size:12px;color:var(--ink-soft)"></span><button type="button" id="next" aria-label="下一帧">→</button></div>
${frames || '<div class="frame"><p>没有可显示的帧：规格未通过格式检查，见下方核验汇总。</p></div>'}
</div>
${spec.notes ? `<h2>要点</h2><p>${rich(spec.notes)}</p>` : ''}
${gl}
${table}
${refs}
</main>
<footer><div class="wrap">由 Organic Chemistry Graph 机理引擎生成 · 单文件，无在线资源 · 分层：${Object.values(LAYERS).join(' / ')}</div></footer>
<script type="application/json" id="ocg-data">${data}<${'/'}script>
<script>${APP}${nvkchem ? NVK_DOWNLOAD : ''}<${'/'}script>
</body>
</html>`;
}

// 本库规则：拒绝任何在线资源（<a href> 参考文献除外）
export function externalResources(html) {
  return [...html.matchAll(/<(?:script|link|img|source|iframe|video|audio|embed|object)\b[^>]*\b(?:src|href|data)="(https?:[^"]+)"|url\(\s*["']?(https?:[^)"']+)|@import\s+["']?(https?:[^"';]+)/g)].map(m => m[1] || m[2] || m[3]);
}
