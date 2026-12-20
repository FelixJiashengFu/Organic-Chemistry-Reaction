// 生成 playground/index.html：在浏览器里输入 SMILES，现场画结构式、算分子式与电子账、识别官能团/TPSA/IR/pKa、查反应守恒、对比双分子相似度，并核验生成单文件机理页。
// 把 core/ 的模块按依赖顺序内联成一个脚本（去掉 import / export），页面单文件、离线可开。
// 运行：node tools/build-playground.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { externalResources } from '../core/page.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const order = ['elements.js', 'smiles.js', 'chem.js', 'layout.js', 'svg.js', 'descriptors.js', 'reaction.js', 'mechanism.js', 'page.js'];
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
<title>结构式与机理工作台｜有机化学图解</title>
<style>
:root{--paper:#f6f5f1;--surface:#fff;--surface-2:#efede7;--ink:#1c1e22;--ink-soft:#5c6068;--rule:#dbd7cc;--accent:#c23b28;--wash:#f6e3de;--link:#2a66ad;--arrow:#e24b4a;--ok:#1f7a4d;--warn:#a5640b;--bad:#c23b28;
--p-fill:#eeedfe;--p-line:#534ab7;--t-fill:#e1f5ee;--t-line:#0f6e56;--a-fill:#fdf1d8;--a-line:#a5640b;--b-fill:#e3eefc;--b-line:#2a66ad;
--display:"Songti SC","Noto Serif CJK SC","Source Han Serif SC",Georgia,serif;--body:"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",system-ui,-apple-system,"Segoe UI",sans-serif;--mono:ui-monospace,SFMono-Regular,Consolas,Menlo,monospace;color-scheme:light}
@media (prefers-color-scheme:dark){:root{--paper:#111316;--surface:#181b20;--surface-2:#1f2329;--ink:#e9e7e2;--ink-soft:#9ca1a9;--rule:#2c3138;--accent:#ff7b62;--wash:#2f1a16;--link:#6ea8ff;--arrow:#ff6b66;--ok:#5dcaa5;--warn:#f0b45a;--bad:#ff7b62;--p-fill:#3c3489;--p-line:#afa9ec;--t-fill:#085041;--t-line:#5dcaa5;--a-fill:#4a3510;--a-line:#f0b45a;--b-fill:#173459;--b-line:#6ea8ff;color-scheme:dark}}
*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink);font-family:var(--body);font-size:15px;line-height:1.7}
.wrap{max-width:980px;margin:0 auto;padding-inline:16px}
header{padding-block:40px 24px;border-bottom:1px solid var(--rule)}
.brand{font-family:var(--mono);font-size:11.5px;letter-spacing:.16em;color:var(--accent);margin:0 0 18px;display:flex;justify-content:space-between;flex-wrap:wrap;gap:12px}.brand a{color:inherit;text-decoration:none}
h1{font-family:var(--display);font-weight:600;font-size:clamp(26px,5vw,40px);margin:0 0 8px}
header p{color:var(--ink-soft);margin:0;max-width:68ch}
h2{font-family:var(--display);font-weight:600;font-size:20px;margin:34px 0 10px}
h3{font-size:14.5px;margin:16px 0 6px;color:var(--ink)}
label{display:block;font-size:13px;color:var(--ink-soft);margin:0 0 4px}
input[type=text],textarea{width:100%;font:14px var(--mono);padding:9px 12px;border:1px solid var(--rule);border-radius:6px;background:var(--surface);color:var(--ink)}
textarea{min-height:170px;resize:vertical;line-height:1.45;font-size:12.5px}
input[type=text]:focus,textarea:focus{outline:2px solid var(--link);outline-offset:1px}
.row{display:grid;grid-template-columns:1fr 220px;gap:12px}
.row2{display:grid;grid-template-columns:1fr 1fr;gap:12px}
@media (max-width:640px){.row,.row2{grid-template-columns:1fr}}
.opts{display:flex;flex-wrap:wrap;gap:14px;align-items:center;margin:10px 0 0;font-size:13px;color:var(--ink-soft)}
.ex{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0 0}
.ex button,.btn{font:12.5px var(--body);border:1px solid var(--rule);background:var(--surface);color:var(--ink);border-radius:999px;padding:3px 12px;cursor:pointer}
.ex button:hover,.btn:hover{background:var(--surface-2)}
.btn-pri{background:var(--accent);color:#fff;border-color:var(--accent);font-weight:600}
.btn-pri:hover{opacity:.9;background:var(--accent)}
.card{background:var(--surface);border:1px solid var(--rule);border-radius:8px;padding:16px;margin-top:14px}
.fig{text-align:center;overflow-x:auto;min-height:120px}
.fig svg{max-width:100%;height:auto}
.kv{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px;margin-top:12px}
.kv div{background:var(--surface-2);border-radius:6px;padding:8px 10px}.kv b{display:block;font-size:11px;color:var(--ink-soft);font-weight:400}.kv span{font-family:var(--mono);font-size:15px}
.pills{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.pill{font-size:12px;background:var(--surface-2);border:1px solid var(--rule);border-radius:999px;padding:2px 10px}
.pill b{font-weight:600;color:var(--accent)}
ul.is{list-style:none;padding:0;margin:12px 0 0;font-size:13.5px}
ul.is li{padding:3px 0 3px 22px;position:relative}ul.is li::before{position:absolute;left:4px;font-weight:700}
ul.is .error::before{content:"✗";color:var(--bad)}ul.is .warning::before{content:"!";color:var(--warn)}ul.is .info::before{content:"i";color:var(--link)}ul.is .pass::before{content:"✓";color:var(--ok)}
ul.nt{margin-top:4px;font-size:12.5px;color:var(--ink-soft)}ul.nt:empty{display:none}
.err{color:var(--bad);font-size:14px}
table{border-collapse:collapse;width:100%;font-size:13px;margin-top:10px}th,td{border:1px solid var(--rule);padding:5px 8px;text-align:left;vertical-align:top}th{background:var(--surface-2);font-weight:600}
.tw{overflow-x:auto}
.rx-vis{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:12px;margin-top:12px;padding-top:10px;border-top:1px dashed var(--rule)}
.rx-arrow{font-size:20px;color:var(--accent);font-weight:600}
.bar{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:12px;padding:8px 10px;background:var(--surface-2);border-radius:6px}
.bar button{font:12.5px var(--body);border:1px solid var(--rule);background:var(--surface);color:var(--ink);border-radius:6px;padding:3px 10px;cursor:pointer}
.bar button.on{border-color:var(--accent);color:var(--accent);font-weight:600}
.muted{font-size:12.5px;color:var(--ink-soft)}
code{font-family:var(--mono);font-size:.9em;background:var(--surface-2);padding:0 4px;border-radius:3px}
footer{border-top:1px solid var(--rule);margin-top:44px;padding-block:20px 44px;font-size:12px;color:var(--ink-soft)}
</style>
</head>
<body>
<header><div class="wrap">
<p class="brand"><a href="../index.html">← ORGANIC CHEMISTRY GRAPH</a><a href="../mcp/index.html">MCP 服务器与开源化学工具 →</a></p>
<h1>结构式与机理工作台</h1>
<p>输入 SMILES，现场画出骨架式，并由同一份数据算出分子式、分子量、不饱和度（与共振式写法无关）、逐原子电子账，以及开源化学信息学描述符（官能团、Ertl TPSA、Lipinski、潜在立体中心、参考 IR 与 pKa）。支持反应守恒、双分子 Morgan 对比与在线核验生成离线机理页，全程在本页完成，零网络依赖。</p>
</div></header>
<main class="wrap">
<h2>01 / 单分子分析与波谱描述符</h2>
<div class="row">
<div><label for="smi">SMILES</label><input type="text" id="smi" value="COc1ccccc1C(=O)O" spellcheck="false" autocomplete="off" autocapitalize="off"></div>
<div><label for="hl">追踪圈（映射号:颜色）</label><input type="text" id="hl" value="" placeholder="1:purple,4:teal" spellcheck="false"></div>
</div>
<div class="opts">
  <label><input type="checkbox" id="lp" checked> 孤对电子</label>
  <label><input type="checkbox" id="mp"> 显示映射号</label>
  <button type="button" class="btn" id="dlsvg">下载 SVG</button>
</div>
<div class="ex" id="ex"></div>
<div class="card">
  <div class="fig" id="fig"></div>
  <div class="kv" id="kv"></div>
  <ul class="is" id="is"></ul>
  <ul class="is nt" id="nt"></ul>
  <div id="fg"></div>
  <details><summary style="cursor:pointer;font-size:13px;color:var(--ink-soft);margin-top:12px">物化描述符与教学参考 IR / pKa</summary><div id="desc"></div></details>
  <details><summary style="cursor:pointer;font-size:13px;color:var(--ink-soft);margin-top:10px">逐原子电子账与杂化</summary><div class="tw"><table id="tb"></table></div></details>
</div>

<h2 id="reactions">02 / 反应守恒、离线分类与结构对比</h2>
<label for="rx">反应 SMILES（反应物&gt;&gt;产物，或 反应物&gt;试剂&gt;产物）</label>
<input type="text" id="rx" value="CC(=O)O.OCC>>CC(=O)OCC.O" spellcheck="false" autocomplete="off">
<div class="ex" id="rxex"></div>
<div class="card" id="rxo"></div>
<div id="family" class="card" hidden>
  <strong id="family-name"></strong>
  <p class="muted" id="family-detail"></p>
  <button type="button" id="rx-workflow">下载工作流 JSON</button>
  <p class="muted">在本地运行 <code>ochem research --input workflow.json --map --reshiki --nmr -o report.zip</code> 可生成可编辑反应图和产物 NMR 预测。需要安装 mapping 与 reshiki 扩展。</p>
</div>

<h3>双分子 Morgan 指纹相似度与差异</h3>
<div class="row2">
  <div><label for="cmpA">分子 A（SMILES）</label><input type="text" id="cmpA" value="CCO" spellcheck="false"></div>
  <div><label for="cmpB">分子 B（SMILES）</label><input type="text" id="cmpB" value="COC" spellcheck="false"></div>
</div>
<div class="ex" id="cmpex"></div>
<div class="card" id="cmpo"></div>

<h2>03 / 机理规格核验与单文件导出（Mechanism Studio）</h2>
<p class="muted">把机理规格 JSON 贴入下方，实时运行 <code>verifyMechanism</code> 逐帧核验弯箭头电子账并预览每帧 SVG，通过后一键导出单文件离线 HTML。</p>
<div class="ex" id="meex"></div>
<textarea id="spec" spellcheck="false" aria-label="机理规格 JSON"></textarea>
<div class="opts">
  <button type="button" class="btn btn-pri" id="runmech">核验并预览</button>
  <button type="button" class="btn" id="dlhtml">导出离线机理页 HTML</button>
  <span class="muted" id="mestatus"></span>
</div>
<div class="card" id="mecho"></div>
</main>
<footer><div class="wrap">Organic Chemistry Graph 机理引擎 v2.3.0 · 与 MCP 服务器、Agent Skill 共用同一份代码（core/）</div></footer>
<script>
${lib}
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
  function run(){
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
    try{history.replaceState(null,'','#'+encodeURIComponent(s))}catch(e){}
  }
  var dlsvg=$('dlsvg');
  if(dlsvg)dlsvg.onclick=function(){if(lastSvg)dlFile('structure.svg','image/svg+xml;charset=utf-8',lastSvg)};

  var RXEX=[
    ['Fischer 酯化','CC(=O)O.OCC>>CC(=O)OCC.O'],
    ['¹⁸O 示踪酯化','CC(=O)[18OH].OCC>>CC(=O)OCC.[18OH2]'],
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
  if(rxex&&rxex.appendChild){
    RXEX.forEach(function(e){var b=document.createElement('button');b.type='button';b.textContent=e[0];b.onclick=function(){$('rx').value=e[1];runRx()};rxex.appendChild(b)});
  }
  function runRx(){
    $('family').hidden=true;
    try{
      var raw=$('rx').value.trim();
      var r=checkReaction(raw);
      var vis='';
      try{
        var p=parseReaction(raw);
        if(p.left&&p.right){
          var sL=renderMolecule(p.left,{bondLength:28});
          var sR=renderMolecule(p.right,{bondLength:28});
          vis='<div class="rx-vis"><div>'+sL+'</div><div class="rx-arrow">→</div><div>'+sR+'</div></div>';
        }
      }catch(e2){}
      $('rxo').innerHTML='<ul class="is"><li class="'+(r.balanced?'pass':'error')+'">'+(r.balanced?'守恒':'不守恒')+'：左 '+esc(r.left.formula)+'（电荷 '+r.left.charge+'，电子 '+r.left.electrons+'） → 右 '+esc(r.right.formula)+'（电荷 '+r.right.charge+'，电子 '+r.right.electrons+'）</li>'+r.issues.map(function(x){return '<li class="'+x.level+'">'+esc(x.msg)+'</li>'}).join('')+'</ul>'+vis;
      try{
        var pred=classifyReaction(raw,model);
        $('family-name').textContent='离线分类 · '+families[pred.label||pred.reason][0];
        $('family-detail').textContent='教学模型仅对已知反应分类，相似度不能预测反应成功率。'+pred.neighbors.map(function(n){return '　'+Math.round(n.similarity*100)+'%  '+n.reaction}).join('');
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
  if(location.hash.length>1){try{$('smi').value=decodeURIComponent(location.hash.slice(1))}catch(e){}}
  run();runRx();runCmp();runMech();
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
