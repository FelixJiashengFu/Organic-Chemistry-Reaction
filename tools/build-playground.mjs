// 生成 playground/index.html：在浏览器里输入 SMILES，现场画结构式、算分子式与电子账、识别官能团/TPSA/IR/pKa、查反应守恒、对比双分子相似度，并核验生成单文件机理页。
// 把 core/ 的模块按依赖顺序内联成一个脚本（去掉 import / export），页面单文件、离线可开。
// 运行：node tools/build-playground.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { externalResources } from '../core/page.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const order = ['elements.js', 'smiles.js', 'map-equivalence.js', 'ring-mapping.js', 'mapping.js', 'chem.js', 'layout.js', 'svg.js', 'descriptors.js', 'reaction.js', 'mechanism.js', 'page.js'];
const embedded = file => JSON.stringify(JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'))).replace(/</g, '\\u003c');
// 先把换行统一成 LF（Windows 默认的 CRLF 检出会让按 \n 匹配的 import 行原样留下），再去掉 import / export。
const lf = s => s.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
const strip = s => s
  .replace(/^import\s+(?:\{[^}]*\}|[^'";]*?)\s+from\s+['"][^'"\n]+['"][ \t]*;?[ \t]*\n/gm, '')
  .replace(/^import\s+['"][^'"\n]+['"][ \t]*;?[ \t]*\n/gm, '')
  .replace(/^export (?=(?:async\s+)?function\b|const\b|class\b|let\b|var\b)/gm, '');
const lib = order
  .map(f => `// ── core/${f} ──\n` + strip(lf(fs.readFileSync(path.join(root, 'core', f), 'utf8'))))
  .join('\n')
  .replace(/<\/script>/gi, '<\\/script>');
if (/^\s*(import|export)\b/m.test(lib)) throw new Error('内联后还有 import / export');

const page = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<meta name="description" content="在浏览器里输入 SMILES：现场画骨架式、导出 SVG、算分子式 / 分子量 / 不饱和度 / Ertl TPSA / 官能团 / 红外与 pKa 参考、检查反应守恒、双分子 Morgan 对比，以及在线核验并导出离线机理页。">
<title>结构工作台 · Organic Chemistry Graph · 有机化学图解</title>
<style>
:root{
  --paper:#eef7ff; --ink:#073466; --ink-soft:#3b5877; --accent:#005fc9; --link:#0059bc; --aqua:#09aeaf;
  --surface:rgba(255,255,255,.65); --surface-2:rgba(219,237,255,.64); --rule:rgba(40,100,154,.17);
  --rim:rgba(255,255,255,.9); --wash:rgba(0,103,228,.09); --glow:rgba(255,255,255,.76);
  --shade:0 12px 36px -15px rgba(7,52,102,.22),0 2px 5px rgba(7,52,102,.04);
  --lens:radial-gradient(ellipse 63% 93% at 104% 0%,#68c9ff77,transparent 72%),radial-gradient(ellipse 70% 62% at 4% 94%,#6de5d839,transparent 70%),linear-gradient(145deg,#fcfeff,#e1f1ff 62%,#f1fbff);
  --glass:linear-gradient(142deg,var(--glow),transparent 55%),var(--surface);
  --body:-apple-system,BlinkMacSystemFont,"Segoe UI Variable","Segoe UI","PingFang SC","Microsoft YaHei","Noto Sans CJK SC",system-ui,sans-serif;
  --mono:ui-monospace,"SFMono-Regular","Cascadia Mono",Consolas,Menlo,monospace;
  color-scheme:light;
}
@media(prefers-color-scheme:dark){:root{
  --paper:#06162a; --ink:#ecf6ff; --ink-soft:#b2cbe2; --accent:#86cbff; --link:#88d9ff;
  --surface:rgba(11,35,62,.71); --surface-2:rgba(41,80,116,.46); --rule:rgba(163,210,249,.19);
  --rim:rgba(209,238,255,.19); --wash:rgba(73,166,255,.16); --glow:rgba(129,201,255,.09);
  --shade:0 15px 35px -12px #020b1799,0 1px 5px #020b1722;
  --lens:radial-gradient(ellipse 63% 93% at 104% 0%,#0059b487,transparent 72%),radial-gradient(ellipse 70% 62% at 4% 94%,#006f6e50,transparent 70%),linear-gradient(145deg,#08111e,#092443 65%,#071b30);
  color-scheme:dark;
}}
*{box-sizing:border-box}
html{scroll-padding-block-start:20px;background:var(--paper)}
body{margin:0;color:var(--ink);font:15px/1.7 var(--body);-webkit-font-smoothing:antialiased;isolation:isolate}
.optics{position:fixed;inset:0;overflow:hidden;pointer-events:none;z-index:-1;background:var(--lens)}
.optics::before,.optics::after{content:"";position:absolute;border-radius:50%;border:1.5px solid var(--rim);background:linear-gradient(155deg,#0067e426 8%,transparent 35%,#ffffff12 53%,#09aeaf22 91%);box-shadow:inset 3px 4px 9px var(--rim),inset 0 15px 40px #4ca5fc21,inset -4px -3px 12px #09aeaf25,0 7px 50px #0067e414;transform:rotate(-32deg)}
.optics::before{width:119vw;height:52vw;right:-40vw;top:-22vw}
.optics::after{width:118vw;height:48vw;left:-73vw;top:42vh;transform:rotate(-39deg)}
.wrap{max-width:1160px;margin:auto;padding-inline:clamp(16px,4vw,48px)}
a{color:var(--link);text-underline-offset:3px}
button,input,textarea{font:inherit;color:inherit}
button{cursor:pointer}
button:disabled{cursor:not-allowed;opacity:.6}
:focus-visible{outline:3px solid var(--accent);outline-offset:4px}
code,pre{font-family:var(--mono);font-size:.93em}
code{border-radius:5px;padding:1px 4px;background:var(--surface-2);overflow-wrap:anywhere}
.topline{display:flex;align-items:center;justify-content:space-between;gap:18px;flex-wrap:wrap;padding:26px 0 30px}
.identity,.links{display:flex;align-items:center;gap:12px}
.identity{font-weight:700;color:var(--ink);line-height:1.25;text-decoration:none;letter-spacing:-.02em}
.identity small{display:block;color:var(--ink-soft);font-weight:500;letter-spacing:.09em;margin-top:3px;font-size:12px}
.identity svg{width:40px;height:40px;color:var(--accent);flex:none}
.links{gap:clamp(12px,2vw,26px);font-size:14px;font-weight:550;flex-wrap:wrap}
.links a{color:var(--ink);text-decoration:none}
.links a:hover{color:var(--link);text-decoration:underline}
.links [aria-current]{color:var(--accent)}
h1,h2,h3{line-height:1.3;text-wrap:balance}
h1{font-size:clamp(32px,4.5vw,49px);line-height:1.22;letter-spacing:-.025em;margin:10px 0 14px}
header p{margin:0;color:var(--ink-soft);max-width:64ch;font-size:16px}
main{padding-block:24px 12px}
.card,.pane,.toolbar,.codebox,.tw.box{background:var(--glass);box-shadow:inset 0 1px 0 var(--rim),var(--shade);border:1px solid var(--rim);border-radius:24px;min-width:0}
@supports((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){
  .pane,.toolbar,.codebox,.card{-webkit-backdrop-filter:blur(23px) saturate(135%);backdrop-filter:blur(23px) saturate(135%)}
}
.note{margin:24px 0 0;color:var(--ink-soft);font-size:13px}
footer{margin-top:30px;border-top:1px solid var(--rule);padding-block:22px 44px;font-size:13px;color:var(--ink-soft)}
@media(max-width:680px){
  .topline{padding:20px 0;gap:16px}
  .identity svg{width:36px;height:36px}
  .links{font-size:13px;gap:6px clamp(10px,4vw,20px)}
  .links a{padding-block:4px}
  header p{font-size:15px}
  .card,.pane,.toolbar,.codebox,.tw.box{border-radius:20px}
  .optics::before{width:170vw;height:100vw;top:-30vw;right:-60vw}
}
@media(prefers-reduced-motion:reduce){*,*::before,*::after{transition:none!important;animation:none!important}}
@media(prefers-reduced-transparency:reduce){.optics{display:none}.card,.pane,.toolbar,.codebox,.tw.box{background:var(--paper);border-color:var(--rule)}}
@media print{.optics{display:none}.wrap{max-width:none;padding:0}.card,.codebox,.pane{break-inside:avoid;box-shadow:none;border-color:var(--rule)}}
:root{--arrow:#d64838;--ok:#006b55;--warn:#8c4c02;--bad:#ad2f2e;--p-fill:#eeedfe;--p-line:#534ab7;--t-fill:#e1f5ee;--t-line:#0f6e56;--a-fill:#fdf1d8;--a-line:#a5640b;--b-fill:#e3eefc;--b-line:#2a66ad}
@media(prefers-color-scheme:dark){:root{--arrow:#ff8176;--ok:#74e7bd;--warn:#f6c47c;--bad:#ff9880;--p-fill:#3c3489;--p-line:#afa9ec;--t-fill:#085041;--t-line:#5dcaa5;--a-fill:#4a3510;--a-line:#f0b45a;--b-fill:#173459;--b-line:#6ea8ff}}
h1{font-size:clamp(30px,4vw,42px)}
.quick{display:flex;gap:12px 24px;flex-wrap:wrap;margin:18px 0 0}
.quick a{text-decoration:none;font-size:14px;font-weight:550}
.quick a:hover{text-decoration:underline}
.pane{padding:clamp(18px,3vw,32px);margin:10px 0 28px}
h2{display:flex;align-items:center;gap:12px;font-size:clamp(19px,2.4vw,24px);margin:0 0 18px}
h2 span{font:600 15px/1.2 var(--mono);color:var(--accent);padding:8px 10px;border-radius:12px;background:var(--wash)}
h3{font-size:17px;margin:24px 0 12px}
label{display:block;font-size:13px;color:var(--ink-soft);font-weight:550;margin:0 0 5px}
input[type=text],textarea{width:100%;font:15px var(--mono);padding:12px 16px;border:1px solid var(--rule);border-radius:15px;background:var(--surface);box-shadow:inset 0 2px 4px #0734660c,0 1px var(--rim)}
textarea{min-height:205px;resize:vertical;line-height:1.5;font-size:13px;margin-top:12px}
input[type=checkbox]{accent-color:var(--accent);width:16px;height:16px}
input::placeholder{color:var(--ink-soft)}
.row,.row2{display:grid;grid-template-columns:minmax(0,1fr) minmax(200px,26%);gap:14px}
.row2{grid-template-columns:repeat(2,minmax(0,1fr))}
.opts,.ex,.bar,.pills{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:12px 0 0}
.opts{gap:10px 16px}
.opts label{display:inline-flex;align-items:center;gap:6px;margin:0;cursor:pointer;min-height:36px}
.ex button,.btn,.bar button,.pill{font:550 13px/1.45 var(--body);border:1px solid var(--rule);background:var(--surface);border-radius:99px;padding:7px 14px}
.ex button:hover,.btn:hover,.bar button:hover{border-color:var(--accent);color:var(--accent)}
.btn-pri,.bar button.on{background:linear-gradient(170deg,#0b74e7,#0057bd);color:#fff;border-color:#0067e4;box-shadow:inset 0 1px 2px #aedcff,0 4px 10px #0067e429}
.btn-pri:hover,.bar button.on:hover{background:#004db0;color:white}
.card{border-radius:18px;box-shadow:inset 0 1px 2px var(--glow);padding:clamp(14px,2vw,22px);margin-top:18px}
.analysis{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.2fr);align-items:center;gap:20px}
.fig{display:grid;place-items:center;min-height:170px;overflow-x:auto;background:radial-gradient(circle at 1px 1px,var(--rule) .7px,transparent 1px) 0 0/18px 18px;border-radius:12px}
.fig svg,.rx-vis svg{max-width:100%;height:auto}
.kv{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(130px,100%),1fr));gap:8px}
.kv div{background:var(--surface-2);border-radius:12px;padding:10px 14px;overflow-wrap:anywhere}
.kv b{display:block;font-size:12px;color:var(--ink-soft);font-weight:500;margin-bottom:2px}
.kv span{font:600 16px/1.35 var(--mono)}
.pill{font-weight:400;border:0;background:var(--surface-2)}
.pill b{font-weight:600;color:var(--accent)}
ul.is{list-style:none;padding:0;margin:12px 0 0;font-size:14px}
ul.is li{padding:3px 0 3px 24px;position:relative;overflow-wrap:anywhere}
ul.is li::before{position:absolute;left:4px;font-weight:700}
ul.is .error::before{content:"✗";color:var(--bad)}
ul.is .warning::before{content:"!";color:var(--warn)}
ul.is .info::before{content:"i";color:var(--link)}
ul.is .pass::before{content:"✓";color:var(--ok)}
ul.nt{margin-top:4px;font-size:13px;color:var(--ink-soft)}
ul.nt:empty{display:none}
.err{color:var(--bad);font-size:14px;overflow-wrap:anywhere}
table{border-collapse:collapse;width:100%;font-size:13px;margin-top:10px}
th,td{border-bottom:1px solid var(--rule);padding:8px 10px;text-align:left;vertical-align:top}
th{background:var(--surface-2);font-weight:600}
.tw{overflow-x:auto}
details{border-top:1px solid var(--rule);margin-top:14px;padding-top:14px}
summary{font-size:14px;font-weight:550;cursor:pointer;color:var(--link)}
.rx-vis{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:14px;margin-top:14px;padding-top:14px;border-top:1px solid var(--rule)}
.rx-side{max-width:100%;min-width:0;max-height:48vh;overflow:auto;overscroll-behavior-inline:contain;scrollbar-color:var(--ink-soft) transparent}
.rx-side svg{display:block}
.rx-side.wide svg{max-width:none!important}
@media(min-width:741px){.rx-vis{flex-wrap:nowrap}.rx-arrow{flex:none}}
.rx-arrow{font-size:24px;color:var(--accent);font-weight:600}
.rx-center{border-top:1px solid var(--rule);padding-top:12px;margin:14px 0 0;overflow-wrap:anywhere}
.rx-center h3{font-size:15px;margin:0}
.rx-center h3 span{font-weight:400;margin-inline-start:10px}
.rx-center th{width:25%;max-width:12em;color:var(--ink);background:none;font-family:var(--mono)}
.rx-center td{font-variant-numeric:tabular-nums}
.rx-center p{font-size:13px;margin:8px 0 0}
.rx-center .rx-caution{color:var(--ink-soft)}
.rx-center .rx-caution.warn{color:var(--warn);font-weight:550}
.rx-symmetry{color:var(--t-line);font-weight:600}
.rx-comparison,.rx-choice{display:flex;align-items:center;flex-wrap:wrap;gap:6px 12px}
.rx-comparison{margin-top:10px}
.rx-comparison .rx-caution{margin:0;flex:1 1 18em}
.rx-choice{gap:8px;margin:0;font-weight:600}
.rx-choice select{font:inherit;color:var(--ink);background:var(--surface);border:1px solid var(--rule);border-radius:12px;min-height:36px;padding:5px 8px;cursor:pointer}
.rx-choice option{background:var(--paper);color:var(--ink)}
.rx-mapped{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:10px;margin-top:10px}
.rx-mapped label{margin:0}
.rx-mapped input{min-width:0;width:100%;border-radius:12px;border:1px solid var(--rule);background:var(--surface);padding:9px 12px;font:13px var(--mono)}
@media(max-width:575px){.rx-mapped{grid-template-columns:minmax(0,1fr) auto;gap:5px 8px}.rx-mapped label{grid-column:1/-1}}
.bar{padding-bottom:14px;border-bottom:1px solid var(--rule);margin:0 0 16px}
.bar button{min-width:36px;padding:7px 10px}
.muted{font-size:14px;color:var(--ink-soft);overflow-wrap:anywhere}
#family-name{color:var(--accent)}
#family-detail{white-space:pre-line}
@media(max-width:740px){.row,.row2,.analysis{grid-template-columns:minmax(0,1fr)}.kv{grid-template-columns:repeat(2,minmax(0,1fr))}.ex button,.btn{font-size:13px;padding:8px 10px}.rx-arrow{width:100%;text-align:center;transform:rotate(90deg)}input[type=text]{font-size:16px}.analysis{gap:12px}.opts{gap:8px}.kv div{padding-inline:9px}.topline{padding-bottom:12px}}
@media(max-width:400px){.card{padding:12px}.ex{gap:6px}.pane{padding:14px}.quick{gap:12px}.opts label{gap:3px}}
${lf(fs.readFileSync(path.join(root, 'app/mapping-inspector.css'), 'utf8'))}
</style>
</head>
<body>
<div class="optics" aria-hidden="true"></div>
<header><div class="wrap">
  <div class="topline">
    <a class="identity" href="../index.html"><svg viewBox="0 0 1024 1024" aria-hidden="true" fill="none" stroke-linecap="round" stroke-linejoin="round">
      <defs><linearGradient id="ocg-tile" x1=".17" y1="0" x2=".76" y2="1"><stop stop-color="#51cfff"/><stop offset=".44" stop-color="#107af0"/><stop offset="1" stop-color="#003dba"/></linearGradient><radialGradient id="ocg-glow" cx=".45" cy=".27" r=".68"><stop stop-color="white"/><stop offset="1" stop-color="#00c2cc"/></radialGradient></defs>
      <rect x="45" y="45" width="934" height="934" rx="246" fill="url(#ocg-tile)"/><path d="M57 300Q53 57 300 57H724Q936 57 963 249Q787 135 569 300T57 495Z" fill="#e2ffff" opacity=".21"/>
      <path d="M499 231 742 371 742 652 499 793 256 652 256 371Z" stroke="white" stroke-width="64"/><path d="M348 425V600M459 664l84 48M560 353l80 46M389 554Q457 381 647 487L598 489M647 487l-24-47" stroke="white" stroke-width="35"/><circle cx="742" cy="371" r="105" fill="url(#ocg-glow)" stroke="white" stroke-width="14"/>
    </svg><span>Organic Chemistry Graph<small>有机化学图解</small></span></a>
    <nav class="links" aria-label="主导航"><a href="../index.html">专题库</a><a href="../practice/index.html">推电子练习</a><a href="../playground/index.html" aria-current="page">结构工作台</a><a href="../mcp/index.html">MCP 工具</a></nav>
  </div>
  <h1>结构式与机理工作台</h1>
  <p>输入 SMILES 或选取示例，查看结构式与分子性质。反应守恒、分类与机理核验均在本页计算。</p>
  <nav class="quick" aria-label="工作台分区"><a href="#molecules">分子分析 ↓</a><a href="#reactions">反应与对比 ↓</a><a href="#mechanisms">机理核验 ↓</a></nav>
</div></header>
<main class="wrap">
<section class="pane" id="molecules">
<h2><span>01</span>分子结构与性质</h2>
<div class="row">
<div><label for="smi">SMILES</label><input type="text" id="smi" value="COc1ccccc1C(=O)O" spellcheck="false" autocomplete="off" autocapitalize="off"></div>
<div><label for="hl">追踪圈（映射号:颜色）</label><input type="text" id="hl" value="" placeholder="1:purple,4:teal" spellcheck="false"></div>
</div>
<div class="opts">
  <label><input type="checkbox" id="lp" checked> 孤对电子</label>
  <label><input type="checkbox" id="mp"> 显示映射号</label>
  <button type="button" class="btn btn-pri" id="dlsvg">下载 SVG</button>
</div>
<div class="ex" id="ex"></div>
<div class="card">
  <div class="analysis"><div class="fig" id="fig"></div><div class="kv" id="kv"></div></div>
  <ul class="is" id="is"></ul>
  <ul class="is nt" id="nt"></ul>
  <div id="fg"></div>
  <details><summary>物化描述符与教学参考 IR / pKa</summary><div id="desc"></div></details>
  <details><summary>逐原子电子账与杂化</summary><div class="tw"><table id="tb"></table></div></details>
</div>

</section>
<section class="pane" id="reactions">
<h2><span>02</span>反应守恒、分类与结构对比</h2>
<label for="rx">反应 SMILES（反应物&gt;&gt;产物，或 反应物&gt;试剂&gt;产物）</label>
<input type="text" id="rx" value="CC(=O)O.OCC>>CC(=O)OCC.O" spellcheck="false" autocomplete="off">
<div class="ex" id="rxex"></div>
<div class="card" id="rxo"></div>
<div id="family" class="card" hidden>
  <strong id="family-name" aria-live="polite"></strong>
  <p class="muted" id="family-detail"></p>
  <div class="opts">
    <a id="rx-practice" hidden>练习同类反应的推电子 →</a>
    <button type="button" class="btn btn-pri" id="rx-workflow">下载工作流 JSON</button>
    <button type="button" class="btn" id="rx-command">复制本地分析命令</button>
    <span class="muted" role="status" id="rx-message"></span>
  </div>
  <div class="muted" id="rx-fallback" hidden><code></code></div>
  <p class="muted">安装本地研究扩展后，在下载目录运行分析命令，生成包含自动原子映射、可编辑反应图和产物 NMR 预测的 report.zip。</p>
</div>

<h3>双分子 Morgan 指纹相似度与差异</h3>
<div class="row2">
  <div><label for="cmpA">分子 A（SMILES）</label><input type="text" id="cmpA" value="CCO" spellcheck="false"></div>
  <div><label for="cmpB">分子 B（SMILES）</label><input type="text" id="cmpB" value="COC" spellcheck="false"></div>
</div>
<div class="ex" id="cmpex"></div>
<div class="card" id="cmpo"></div>

</section>
<section class="pane" id="mechanisms">
<h2><span>03</span>机理核验与导出</h2>
<p class="muted">选择示例或粘贴机理 JSON，逐帧检查弯箭头的电子去向，预览并导出单文件离线页面。</p>
<div class="ex" id="meex"></div>
<textarea id="spec" spellcheck="false" aria-label="机理规格 JSON"></textarea>
<div class="opts">
  <button type="button" class="btn btn-pri" id="runmech">核验并预览</button>
  <button type="button" class="btn" id="dlhtml">导出离线机理页 HTML</button>
  <span class="muted" id="mestatus" role="status"></span>
</div>
<div class="card" id="mecho"></div>
</section>
</main>
<footer><div class="wrap">Organic Chemistry Graph 机理引擎 v2.10.0 · 与 MCP 服务器、Agent Skill 共用同一份代码（core/）</div></footer>
<script>
${lib}
${lf(fs.readFileSync(path.join(root, 'app/mapping-inspector.js'), 'utf8')).replace(/<\/script/gi, '<\\/script')}
(function(){
  var $=function(id){return document.getElementById(id)};
  var EX=[
    ['邻甲氧基苯甲酸','COc1ccccc1C(=O)O'],['阿司匹林','CC(=O)Oc1ccccc1C(=O)O'],['环己基苯','C1CCCCC1c1ccccc1'],
    ['巴豆醛','CC=CC=O'],['咖啡因','Cn1cnc2c1c(=O)n(C)c(=O)n2C'],['硝基苯','[O-][N+](=O)c1ccccc1'],
    ['乳酸','CC(O)C(=O)O'],['叔丁基正离子','C[C+](C)C'],['甲基自由基','[CH3]'],['吡啶','c1ccncc1'],
    ['四面体中间体','C[C:1]([OH:3])([O:2][H:9])[O+:4]([H:6])CC'],['RuO₄','O=[Ru](=O)(=O)=O']
  ];
  var exBox=$('ex');
  if(exBox&&exBox.appendChild){
    EX.forEach(function(e){var b=document.createElement('button');b.type='button';b.textContent=e[0];b.onclick=function(){$('smi').value=e[1];$('hl').value=/:\\d/.test(e[1])?'1:purple,4:teal':'';run()};exBox.appendChild(b)});
  }
  function esc(s){return String(s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
  function hl(){var o={};$('hl').value.split(',').forEach(function(p){var a=p.trim().split(':');if(a[0])o[+a[0]]=a[1]||'purple'});return o}
  function dlFile(name,mime,text){
    if(typeof Blob==='undefined'||typeof URL==='undefined'||!URL.createObjectURL)return;
    var a=document.createElement('a');
    var url=URL.createObjectURL(new Blob([text],{type:mime}));
    a.href=url;a.download=name;document.body.appendChild(a);a.click();document.body.removeChild(a);
    setTimeout(function(){URL.revokeObjectURL(url)},1000);
  }
  var lastSvg='';
  function run(keepSection){
    var s=$('smi').value.trim();
    try{
      var svg=renderMolecule(s,{highlight:hl(),lonePairs:$('lp').checked?undefined:false,showMaps:$('mp').checked});
      lastSvg=standaloneSVG(svg);
      var a=analyze(s);
      var d=descriptors(s);
      $('fig').innerHTML=svg;
      // 不饱和度与共振式写法无关；图上直接数的“环 + π 键”随画法变，只在两者不同时另列；notes 是引擎对所用约定的说明
      var kv=[['分子式',a.display],['分子量',a.molecularWeight],['单同位素质量',a.monoisotopicMass],['不饱和度',a.unsaturation]];
      if(typeof a.ringsPlusPi==='number'&&a.ringsPlusPi!==a.unsaturation)kv.push(['环 + π 键（按此画法）',a.ringsPlusPi]);
      kv.push(['电子总数',a.electrons+'（'+(a.electrons%2?'奇':'偶')+'）'],['Ertl TPSA',d.tpsa+' Å²'],['Fsp³ / 环数',d.fsp3+' / '+d.ringCount],['组分',a.species.map(function(x){return x.display}).join(' + ')]);
      $('kv').innerHTML=kv.map(function(k){return '<div><b>'+esc(k[0])+'</b><span>'+esc(k[1])+'</span></div>'}).join('');
      $('is').innerHTML=a.issues.length?a.issues.map(function(x){return '<li class="'+x.level+'">'+esc(x.msg)+'</li>'}).join(''):'<li class="pass">每个原子的价层与形式电荷都自洽</li>';
      $('nt').innerHTML=(a.notes||[]).map(function(n){return '<li class="info">'+esc(n)+'</li>'}).join('');
      var fgEl=$('fg');
      if(fgEl){
        fgEl.innerHTML=d.functionalGroups.length?'<div class="pills">'+d.functionalGroups.map(function(g){return '<span class="pill" title="'+esc(g.en)+'"><b>'+esc(g.zh)+'</b> ×'+g.count+(g.notes&&g.notes.length?' · '+esc(g.notes.join('/')):'')+'</span>'}).join('')+'</div>':'<p class="muted" style="margin-top:8px">未检出特定含杂原子/多重键官能团（饱和烷烃）</p>';
      }
      var descEl=$('desc');
      if(descEl){
        var st=d.stereocenters;
        var stTxt=(st.chiralCandidates.length?'潜在手性碳 #'+st.chiralCandidates.join(', #'):'无潜在手性碳')+' · '+(st.ezCandidates.length?st.ezCandidates.length+' 处潜在 E/Z 双键':'无潜在 E/Z 双键');
        var irHtml=d.irBands.length?'<table><tr><th>波数区间</th><th>归属</th><th>官能团</th><th>峰形与备注</th></tr>'+d.irBands.map(function(b){return '<tr><td><code>'+esc(b.range)+'</code></td><td>'+esc(b.mode)+'</td><td>'+esc(b.group)+'</td><td>'+esc(b.shape+(b.note?'（'+b.note+'）':''))+'</td></tr>'}).join('')+'</table>':'<p class="muted">仅含饱和 C–H / C–C 骨架吸收（~2850–2960 cm⁻¹）。</p>';
        var pkHtml=d.pkaSites.length?'<table><tr><th>类型</th><th>位点</th><th>水相参考 pKa</th><th>DMSO / 说明</th></tr>'+d.pkaSites.map(function(p){return '<tr><td>'+(p.role==='acid'?'酸':'碱')+'</td><td>'+esc(p.group)+'</td><td>'+esc(p.pkaWater||'—')+'</td><td>'+esc((p.pkaDmso?p.pkaDmso+' · ':'')+(p.note||''))+'</td></tr>'}).join('')+'</table>':'<p class="muted">无典型弱酸或弱碱官能团位点。</p>';
        descEl.innerHTML='<div class="kv"><div><b>HBD / HBA</b><span>'+d.hbd+' / '+d.hba+'</span></div><div><b>可旋转键</b><span>'+d.rotatableBonds+'</span></div><div><b>芳香环</b><span>'+d.aromaticRingCount+'</span></div><div><b>立体中心候选</b><span style="font-size:12.5px">'+esc(stTxt)+'</span></div></div><p class="muted" style="margin:8px 0 4px">'+esc(d.irNote)+'</p>'+irHtml+'<p class="muted" style="margin:10px 0 4px">'+esc(d.pkaNote)+'</p>'+pkHtml;
      }
      var hybMap=d.hybridization||[];
      $('tb').innerHTML='<tr><th>#</th><th>元素</th><th>杂化</th><th>映射号</th><th>电荷</th><th>H</th><th>孤对</th><th>单电子</th><th>价层电子</th></tr>'+a.atoms.map(function(t,idx){var hy=hybMap[idx]?hybMap[idx].hybridization:'';return '<tr><td>'+t.index+'</td><td>'+t.el+'</td><td>'+esc(hy||'—')+'</td><td>'+(t.map==null?'':t.map)+'</td><td>'+t.charge+'</td><td>'+t.h+'</td><td>'+(t.lonePairs==null?'—':t.lonePairs)+'</td><td>'+(t.unpaired||'')+'</td><td>'+(t.shellElectrons==null?'—':t.shellElectrons)+'</td></tr>'}).join('');
    }catch(e){lastSvg='';$('fig').innerHTML='<p class="err">'+esc(e.message)+'</p>';$('kv').innerHTML='';$('is').innerHTML='';$('nt').innerHTML='';$('tb').innerHTML='';if($('fg'))$('fg').innerHTML='';if($('desc'))$('desc').innerHTML=''}
    if(keepSection!==true){try{history.replaceState(null,'','#'+encodeURIComponent(s))}catch(e){}}
  }
  var dlsvg=$('dlsvg');
  if(dlsvg)dlsvg.onclick=function(){if(lastSvg)dlFile('structure.svg','image/svg+xml;charset=utf-8',lastSvg)};

  var RXEX=[
    ['Fischer 酯化','CC(=O)O.OCC>>CC(=O)OCC.O'],
    ['乙烯加溴','C=C.BrBr>>BrCCBr'],
    ['SN2 · 自动映射','CCBr.[OH-]>>CCO.[Br-]'],
    ['SN2 · 原子映射','[CH3:1][Br:2].[OH-:3]>>[CH3:1][OH:3].[Br-:2]'],
    ['¹⁸O 示踪酯化','CC(=O)[18OH].OCC>>CC(=O)OCC.[18OH2]'],
    ['多环缩环 · 结构示例','C1CCCCC1'.repeat(3)+'>>'+'C1CCCC1C'.repeat(3)],
    ['2048 原子 · 长链取代','C'.repeat(2046)+'Br.[OH-]>>'+'C'.repeat(2046)+'O.[Br-]'],
    ['羟醛缩合','CC=O.CC=O>>CC=CC=O.O'],
    ['Diels–Alder [4+2]','C=CC=C.C=CC=O>>O=CC1CC=CCC1'],
    ['烯烃 + HBr','C=CC.Br>>CC(Br)C'],
    ['苯溴代','c1ccccc1.BrBr>>Brc1ccccc1.Br']
  ];
  var rxex=$('rxex');
  var families=${embedded('app/reaction-labels.json')};
  var model=${embedded('skills/organic-chemistry-graph/assets/reaction-model.json')};
  $('rx-workflow').onclick=function(){
    dlFile('workflow.json','application/json',JSON.stringify({schema:'ocg-workflow/1',reactions:[$('rx').value.trim()]},null,2));
  };
  $('rx-command').onclick=async function(){
    var cmd='ochem research --input workflow.json --map --reshiki --nmr -o report.zip';
    try{
      await navigator.clipboard.writeText(cmd);
      $('rx-message').textContent='命令已复制';
      $('rx-fallback').hidden=true;
    }catch(e){
      $('rx-message').textContent='请手动复制命令';
      $('rx-fallback').querySelector('code').textContent=cmd;
      $('rx-fallback').hidden=false;
    }
  };
  if(rxex&&rxex.appendChild){
    RXEX.forEach(function(e){var b=document.createElement('button');b.type='button';b.textContent=e[0];b.onclick=function(){$('rx').value=e[1];runRx()};rxex.appendChild(b)});
  }
  $('rxo').addEventListener('click',async function(e){
    if(e.target.matches('.rx-mapped input'))e.target.select();
    var button=e.target.closest('.rx-mapped button');
    if(!button)return;
    var field=button.parentElement.querySelector('input');
    try{await navigator.clipboard.writeText(field.value);button.textContent='已复制'}
    catch{field.select();button.textContent='请手动复制'}
  });
  // 只更新对应的结构、可复制文本和净变化。保留选择框焦点与原映射的推断提示。
  var primaryCenter,displayCenter;
  var inspectMapping=mappingInspector($('rxo'),{esc:esc,download:dlFile,probe:isotopeProbe,source:$('rx'),
    refocus:function(map){
      var host=$('rx-figure');
      if((+host.dataset.focus||0)===map)return;
      host.dataset.focus=map;
      host.innerHTML=reactionFigure(displayCenter,$('rx').value.trim(),map);
      if(!map)revealReactionCenter();
    }});
  $('rxo').addEventListener('change',function(e){
    if(e.target.id!=='rx-choice')return;
    var n=+e.target.value;
    var c=n?checkReaction(primaryCenter.mapping.alternatives[n-1],{autoMap:false}).center:primaryCenter;
    $('rx-mapped').value=c.mapping.reaction;
    $('rx-copy').textContent='复制';
    displayCenter=c;
    $('rx-figure').dataset.focus=0;
    $('rx-figure').innerHTML=reactionFigure(c);
    revealReactionCenter();
    $('rx-changes').innerHTML=centerChanges(c);
    inspectMapping($('rx').value.trim(),primaryCenter.mapping,n);
  });
  function centerPanel(c){
    var m=c.mapping;
    if(c.status==='unmapped'){
      var reasons={
        provided:'两侧没有可匹配的映射号。请给同一原子使用相同编号。',
        unbalanced:'反应式不守恒，已跳过自动映射。请先配平。',
        atom_inventory:'两侧单独列出的原子无法一一对应。请统一两侧氢原子的显式写法。',
        size_limit:'自动映射每侧最多支持 2048 个显式原子。请提供原子映射号。',
        search_limit:'达到搜索上限，未找到映射。请提供原子映射号。'
      };
      return '<p class="rx-center muted">'+(reasons[m.reason]||'请提供原子映射号以比较反应中心。')+'</p>';
    }
    if(c.status==='invalid')return '<p class="rx-center err">无法比较反应中心。请核对价键和映射号，确保编号在每侧唯一且对应相同元素和同位素。</p>';
    var inferred=m.source==='inferred',source=inferred?'自动推断':'沿用输入编号',caution=[];
    if(m.symmetryCollapsed)caution.push('<strong class="rx-symmetry">已合并仅交换对称等价原子编号的方案。</strong>');
    if(m.ambiguous)caution.push('有多个不同的映射方案得分相同，请比较原子去向。');
    else if(inferred)caution.push('映射根据结构变化推断，请核对原子来源。');
    if(m.truncated)caution.push('还可能有其他得分相同的方案。');
    var count=Math.min(4,m.alternatives.length+1);
    var chooser=count>1?'<label class="rx-choice">比较映射<select id="rx-choice" aria-describedby="rx-caution">'+
      Array.from({length:count},function(_,n){return '<option value="'+n+'">方案 '+(n+1)+' / '+count+'</option>'}).join('')+'</select></label>':'';
    var mapped=inferred&&m.reaction?'<div class="rx-mapped"><label for="rx-mapped">映射 SMILES</label>'+
      '<input id="rx-mapped" readonly spellcheck="false" value="'+esc(m.reaction)+'"><button type="button" id="rx-copy" class="btn">复制</button></div>':'';
    return '<section class="rx-center"><h3>反应中心 · 净变化<span class="muted">'+source+' · 匹配 '+esc(c.matched)+' 个原子</span></h3>'+
      (caution.length?'<div class="rx-comparison">'+chooser+'<p class="rx-caution'+(m.ambiguous||m.truncated?' warn':'')+'" id="rx-caution">'+caution.join(' ')+'</p></div>':'')+mapped+
      (m.analysis?'<div class="rx-inspector"></div>':'')+
      '<div id="rx-changes" aria-live="polite" aria-atomic="true">'+centerChanges(c)+'</div></section>';
  }
  function centerChanges(c){
    var rows=[],notes=[],kinds={formed:'成键',broken:'断键',order:'键级变化'};
    if(c.status==='partial')notes.push(c.reason==='not_conserved'
      ?'反应式不守恒，净变化仅供参考。':'映射不完整，只能比较两侧匹配的原子，可能遗漏变化。');
    if(c.missingLeft.length)notes.push('反应物缺少映射号 '+c.missingLeft.join('、')+'。');
    if(c.missingRight.length)notes.push('产物缺少映射号 '+c.missingRight.join('、')+'。');
    function row(name,text){rows.push('<tr><th scope="row">'+esc(name)+'</th><td>'+esc(text)+'</td></tr>')}
    c.bonds.forEach(function(b){
      var name=b.maps.map(function(m,i){return b.elements[i]+m}).join('–');
      row(name,kinds[b.kind]+' '+b.before+' → '+b.after);
    });
    var props={charge:'形式电荷',h:'附带氢数',nonbonding:'非键电子',unpaired:'未配对电子'};
    function value(n){return n==null?'未知':String(n)}
    c.atoms.forEach(function(a){
      var changes=Object.keys(props).filter(function(k){return a.before[k]!==a.after[k]})
        .map(function(k){return props[k]+' '+value(a.before[k])+' → '+value(a.after[k])});
      if(changes.length)row(a.el+a.map,changes.join(' · '));
    });
    if(!rows.length&&c.matched)notes.push('匹配范围内未检测到净变化。');
    if(c.ignoredKekuleBonds)notes.push('已忽略芳环等价画法中的 '+c.ignoredKekuleBonds+' 处键级差异。');
    if(c.atoms.some(function(a){return a.before.h!==a.after.h}))notes.push('附带氢数包括隐含氢和方括号内的氢计数，不含单独列出的氢原子。');
    notes.push('净变化不能证明反应机理或立体化学。');
    return (rows.length?'<table aria-label="原子与键的净变化">'+rows.join('')+'</table>':'')+'<p class="muted">'+esc(notes.join(' '))+'</p>';
  }
  function reactionFigure(c,raw,focusMap){
    try{
      var p=parseReaction(c.mapping.reaction||raw);
      var view=c.matched>12||(raw||'').length>96?'rx-side wide':'rx-side';
      function side(s,label){return '<div class="'+view+'" role="group" aria-label="'+label+'">'+renderReactionSide(s,c,{atomTargets:!!primaryCenter.mapping.analysis,localView:true,focusMap:focusMap})+'</div>'}
      if(!p.left||!p.right||(!c.matched&&(raw||'').length>2000))return '';
      var l=side(p.left,'反应物'),r=side(p.right,'产物');
      var hint=l.includes('data-local-view=')||r.includes('data-local-view=')?'<p class="rx-local">局部结构 · 省略号表示结构向外延伸，计算仍覆盖全部原子。</p>':'';
      if(l&&r)return hint+'<div class="rx-vis">'+l+'<div class="rx-arrow">→</div>'+r+'</div>';
    }catch(e){}
    return '';
  }
  // 在长链的结构图中显示首个发生变化的原子，页面本身保持原来的滚动位置。
  function revealReactionCenter(){
    var out=$('rxo');
    if(!out.querySelectorAll)return;
    out.querySelectorAll('.rx-side').forEach(function(side){
      if(side.scrollWidth<=side.clientWidth&&side.scrollHeight<=side.clientHeight)return;
      side.tabIndex=0;
      var halo=side.querySelector('circle[style*="--t-fill"]');
      if(!halo)return;
      var box=side.getBoundingClientRect(),point=halo.getBoundingClientRect();
      side.scrollLeft=point.left-box.left+(point.width-side.clientWidth)/2;
      side.scrollTop=point.top-box.top+(point.height-side.clientHeight)/2;
    });
  }
  function runRx(){
    $('family').hidden=true;
    try{
      var raw=$('rx').value.trim();
      var r=checkReaction(raw,{explainMapping:true});
      displayCenter=primaryCenter=r.center;
      var vis='<div id="rx-figure">'+reactionFigure(primaryCenter,raw)+'</div>';
      $('rxo').innerHTML='<ul class="is"><li class="'+(r.balanced?'pass':'error')+'">'+(r.balanced?'守恒':'不守恒')+'：左 '+esc(r.left.formula)+'（电荷 '+r.left.charge+'，电子 '+r.left.electrons+'） → 右 '+esc(r.right.formula)+'（电荷 '+r.right.charge+'，电子 '+r.right.electrons+'）</li>'+r.issues.map(function(x){return '<li class="'+x.level+'">'+esc(x.msg)+'</li>'}).join('')+'</ul>'+vis+centerPanel(r.center);
      revealReactionCenter();
      inspectMapping(raw,r.center.mapping,0);
      try{
        var pred=classifyReaction(raw,model),family=families[pred.label||pred.reason];
        $('family-name').textContent='离线分类 · '+family[0];
        $('rx-practice').hidden=!family[2];
        if(family[2])$('rx-practice').href='../practice/index.html#'+family[2];
        $('family-detail').textContent='教学模型仅对已知反应分类，相似度不能预测反应成功率。'+pred.neighbors.map(function(n){return '\\n'+Math.round(n.similarity*100)+'%  '+n.reaction}).join('');
        $('family').hidden=false;
      }catch(ignored){}
    }catch(e){$('rxo').innerHTML='<p class="err">'+esc(e.message)+'</p>'}
  }

  var CMPEX=[
    ['乙醇 vs 甲醚（官能团异构）','CCO','COC'],
    ['乙醇 vs 丙醇（同系物）','CCO','CCCO'],
    ['吡啶两种写法（同物）','c1ccncc1','C1=CC=NC=C1'],
    ['阿司匹林 vs 水杨酸','CC(=O)Oc1ccccc1C(=O)O','Oc1ccccc1C(=O)O']
  ];
  var cmpex=$('cmpex');
  if(cmpex&&cmpex.appendChild){
    CMPEX.forEach(function(e){var b=document.createElement('button');b.type='button';b.textContent=e[0];b.onclick=function(){$('cmpA').value=e[1];$('cmpB').value=e[2];runCmp()};cmpex.appendChild(b)});
  }
  function runCmp(){
    var ca=$('cmpA'),cb=$('cmpB'),co=$('cmpo');
    if(!ca||!cb||!co)return;
    try{
      var c=compareMolecules(ca.value.trim(),cb.value.trim());
      var addTxt=c.delta.addedGroups.map(function(g){return '+'+g.zh+'('+g.delta+')'}).join('，')||'无';
      var remTxt=c.delta.removedGroups.map(function(g){return '−'+g.zh+'('+g.delta+')'}).join('，')||'无';
      co.innerHTML='<div class="kv"><div><b>Morgan Tanimoto</b><span>'+c.tanimoto+'</span></div><div><b>结构关系</b><span style="font-size:13px">'+esc(c.relationship)+'</span></div><div><b>Δ 分子式 / MW</b><span style="font-size:13px">'+esc(c.delta.formulaDiff)+'（'+(c.delta.mwDiff>=0?'+':'')+c.delta.mwDiff+'）</span></div><div><b>Δ TPSA / Ω</b><span>'+(c.delta.tpsaDiff>=0?'+':'')+c.delta.tpsaDiff+' Å² / '+(c.delta.unsaturationDiff>=0?'+':'')+c.delta.unsaturationDiff+'</span></div></div><p class="muted" style="margin:10px 0 0">A（'+esc(c.a.display)+'）：'+esc(c.a.functionalGroups.join('、')||'无')+'<br>B（'+esc(c.b.display)+'）：'+esc(c.b.functionalGroups.join('、')||'无')+'<br>官能团变化：新增 '+esc(addTxt)+'；减少 '+esc(remTxt)+'</p>';
    }catch(e){co.innerHTML='<p class="err">'+esc(e.message)+'</p>'}
  }

  var SAMPLE_SPECS={
    hbr:{
      id:'alkene-hbr-demo',
      title:'丙烯 + HBr 亲电加成（马氏规则）',
      highlight:{'1':'purple','2':'teal','4':'amber'},
      frames:[
        {title:'π 键质子化',layer:'literature',caption:'C1=C2 进攻 H3，注意写明 to: ["ene:1","hbr:3"]。',species:[{id:'ene',smiles:'[CH2:1]=[CH:2]C',label:'丙烯'},{id:'hbr',smiles:'[H:3][Br:4]',label:'HBr'}],arrows:[{from:['ene:1','ene:2'],to:['ene:1','hbr:3']},{from:['hbr:3','hbr:4'],to:'hbr:4'}]},
        {title:'Br⁻ 亲核捕获',layer:'literature',caption:'Br4 孤对进攻仲碳正离子 C2。',species:[{id:'cat',smiles:'[H:3][CH2:1][CH+:2]C',label:'仲碳正离子'},{id:'br',smiles:'[Br-:4]',label:'Br⁻'}],arrows:[{from:'br:4',to:'cat:2'}]},
        {title:'产物：2-溴丙烷',layer:'exact',caption:'得到 Markovnikov 产物。',species:[{id:'prod',smiles:'[H:3][CH2:1][CH:2]([Br:4])C',label:'2-溴丙烷'}]}
      ]
    },
    sn2:{
      id:'sn2-demo',
      title:'SN2 亲核取代：HO⁻ + CH₃Br → CH₃OH + Br⁻',
      highlight:{'1':'purple','2':'teal','3':'amber'},
      frames:[
        {title:'背面进攻与协同离去',layer:'literature',caption:'HO⁻ 进攻 C2，同时 C2–Br3 键异裂，电子交给离去基团 Br3。',species:[{id:'oh',smiles:'[OH-:1]',label:'HO⁻'},{id:'mebr',smiles:'[CH3:2][Br:3]',label:'溴甲烷'}],arrows:[{from:'oh:1',to:'mebr:2'},{from:['mebr:2','mebr:3'],to:'mebr:3'}]},
        {title:'产物：甲醇 + Br⁻',layer:'exact',caption:'构型翻转，电荷守恒。',species:[{id:'meoh',smiles:'[CH3:2][OH:1]',label:'甲醇'},{id:'br',smiles:'[Br-:3]',label:'Br⁻'}]}
      ]
    }
  };
  var meex=$('meex'),specEl=$('spec'),meIdx=0,lastReport=null,lastSpec=null;
  if(specEl)specEl.value=JSON.stringify(SAMPLE_SPECS.hbr,null,2);
  if(meex&&meex.appendChild){
    [['示例：丙烯 + HBr','hbr'],['示例：SN2 取代','sn2']].forEach(function(e){
      var b=document.createElement('button');b.type='button';b.textContent=e[0];
      b.onclick=function(){if(specEl){specEl.value=JSON.stringify(SAMPLE_SPECS[e[1]],null,2);meIdx=0;runMech()}};
      meex.appendChild(b);
    });
  }
  function renderMechFrame(){
    var box=$('mecho');
    if(!box||!lastReport||!lastReport.frames||!lastReport.frames.length)return;
    var n=lastReport.frames.length;
    meIdx=Math.max(0,Math.min(n-1,meIdx));
    var fr=lastReport.frames[meIdx];
    var pills=lastReport.frames.map(function(_,i){return '<button type="button" data-f="'+i+'" class="'+(i===meIdx?'on':'')+'">'+(i+1)+'</button>'}).join('');
    var bad=lastReport.checks.filter(function(c){return !c.ok});
    var chkHtml=bad.length?'<ul class="is">'+bad.map(function(c){return '<li class="'+c.level+'">'+(c.frame!=null?'[帧'+(c.frame+1)+'] ':'')+esc(c.name)+'：'+esc(c.detail)+'</li>'}).join('')+'</ul>':'<ul class="is"><li class="pass">全部 '+lastReport.summary.total+' 项核验通过（0 错误，0 提醒）</li></ul>';
    box.innerHTML='<div class="bar">'+pills+'<span style="margin-left:auto;font-size:12px;color:var(--ink-soft)">帧 '+(meIdx+1)+' / '+n+'：'+esc(fr.title)+'</span></div><div class="fig">'+(fr.svg||'<p class="err">'+esc(fr.error||'未绘制')+'</p>')+'</div>'+chkHtml;
    if(box.querySelectorAll)box.querySelectorAll('button[data-f]').forEach(function(btn){btn.onclick=function(){meIdx=+btn.getAttribute('data-f');renderMechFrame()}});
  }
  function runMech(){
    if(!specEl||!$('mecho'))return;
    try{
      var s=JSON.parse(specEl.value);
      var r=verifyMechanism(s);
      lastSpec=s;lastReport=r;
      if($('mestatus'))$('mestatus').textContent=(r.ok?'✓ 核验通过':'✗ 核验未通过')+' · '+r.summary.passed+'/'+r.summary.total+'（错 '+r.summary.errors+' / 醒 '+r.summary.warnings+'）';
      renderMechFrame();
    }catch(e){
      lastSpec=null;lastReport=null;
      if($('mestatus'))$('mestatus').textContent='JSON 或规格错误';
      $('mecho').innerHTML='<p class="err">'+esc(e.message)+'</p>';
    }
  }
  if($('runmech'))$('runmech').onclick=runMech;
  if($('dlhtml'))$('dlhtml').onclick=function(){
    runMech();
    if(!lastSpec||!lastReport)return;
    var html=buildPage(lastSpec,{report:lastReport});
    var name=((lastSpec.id||'mechanism').replace(/[^\\w\\u4e00-\\u9fff.-]+/g,'-')||'mechanism')+'.html';
    dlFile(name,'text/html;charset=utf-8',html);
  };

  ['smi','hl'].forEach(function(id){$(id).addEventListener('input',run)});['lp','mp'].forEach(function(id){$(id).addEventListener('change',run)});
  $('rx').addEventListener('input',runRx);
  if($('cmpA'))$('cmpA').addEventListener('input',runCmp);
  if($('cmpB'))$('cmpB').addEventListener('input',runCmp);
  var section=['#molecules','#reactions','#mechanisms'].includes(location.hash);
  if(!section&&location.hash.length>1){try{$('smi').value=decodeURIComponent(location.hash.slice(1))}catch(e){}}
  if(location.search==='?example=large')$('rx').value='C'.repeat(2046)+'Br.[OH-]>>'+'C'.repeat(2046)+'O.[Br-]';
  if(location.search==='?example=ethene')$('rx').value='C=C.BrBr>>BrCCBr';
  if(location.search==='?example=sn2')$('rx').value='CCBr.[OH-]>>CCO.[Br-]';
  if(location.search==='?example=rings')$('rx').value='C1CCCCC1'.repeat(3)+'>>'+'C1CCCC1C'.repeat(3);
  run(section);runRx();runCmp();runMech();
})();
</script>
</body>
</html>
`;
// 本文件自己若是 CRLF 检出，模板里的换行也会是 CRLF；输出统一成 LF，生成结果与平台无关。
const html = lf(page);
const ext = externalResources(html);
if (ext.length) throw new Error('页面引用了在线资源：' + ext.join(', '));
fs.mkdirSync(path.join(root, 'playground'), { recursive: true });
fs.writeFileSync(path.join(root, 'playground', 'index.html'), html);
console.log(JSON.stringify({ written: 'playground/index.html', bytes: Buffer.byteLength(html) }));
