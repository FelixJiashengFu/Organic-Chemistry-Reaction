// 独立 App：单文件页面的打包、离线约束、引擎一致性与 macOS 外壳的编译检查。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { gunzipSync } from 'node:zlib';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { bundleCore, buildAppHTML } from '../tools/build-app.mjs';
import { listTopics, specTopics } from '../tools/topic-facts.mjs';
import * as core from '../core/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJSON = p => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));

test('macOS HTML file picker accepts editor formats as well as JSON specs', () => {
  const template = fs.readFileSync(path.join(root, 'app/template.html'), 'utf8');
  const swift = fs.readFileSync(path.join(root, 'app/macos/main.swift'), 'utf8');
  const accept = template.match(/id="rs-file" accept="([^"]+)"/)[1].split(',');
  const picker = swift.split('runOpenPanelWith parameters:')[1].split('panel.beginSheetModal')[0];
  assert.match(picker, /allowedContentTypes = \[UTType.json\] \+ formats.compactMap/);
  assert.deepEqual(JSON.parse(picker.match(/let formats = (\[.*\])/)[1]), accept.map(ext => ext.slice(1)));
});

test('版本号：package.json、mcp/package.json、core VERSION 与 SKILL.md 一致', () => {
  const v = readJSON('package.json').version;
  assert.equal(readJSON('mcp/package.json').version, v);
  assert.equal(core.VERSION, v);
  assert.match(fs.readFileSync(path.join(root, 'skills/organic-chemistry-graph/SKILL.md'), 'utf8'), new RegExp(`^\\s+version: ${v.replace(/\./g, '\\.')}$`, 'm'));
});

test('bundleCore：打包后的引擎在无模块环境里运行，结果与 core/ 逐字相同', () => {
  const ctx = vm.createContext({ console, TextEncoder, btoa: s => Buffer.from(s, 'binary').toString('base64') });
  vm.runInContext(bundleCore() + '\n;globalThis.OCGLib = OCGLib;', ctx);
  const L = ctx.OCGLib;
  for (const fn of ['analyze', 'descriptors', 'renderMolecule', 'checkReaction', 'compareMolecules', 'verifyMechanism', 'buildPage', 'mechanismToCDXML', 'moleculeToCDXML']) assert.equal(typeof L[fn], 'function', fn);
  assert.equal(L.analyze('CC(=O)O').display, core.analyze('CC(=O)O').display);
  assert.equal(L.renderMolecule('c1ccccc1O'), core.renderMolecule('c1ccccc1O'));
  const spec = readJSON('topics/fischer-esterification/spec.json');
  assert.equal(L.mechanismToCDXML(spec).cdxml, core.mechanismToCDXML(spec).cdxml);
  assert.equal(L.VERSION, core.VERSION);
});

test('buildAppHTML：单文件、零外链、topics/ 里的专题齐全，占位符全部替换，脚本都能编译', async () => {
  const { html, topics, version } = await buildAppHTML();
  const ids = listTopics(root).map(t => t.id);
  assert.ok(ids.length >= 22, `topics/ 里只有 ${ids.length} 个专题`);
  assert.equal(topics, ids.length);
  assert.equal(version, core.VERSION);
  assert.doesNotMatch(html, /__(?:CSS|DATA|LIB|APP|FAVICON|LOGO|VERSION|BUILD|TOPICS|I_[A-Z]+)__/);
  assert.equal(core.externalResources(html).length, 0);
  const scripts = [...html.matchAll(/<script(?: type="([^"]+)")?[^>]*>([\s\S]*?)<\/script>/g)];
  // 内嵌的专题页与引擎里的 </script 都已转义：整页只剩 4 个真正的结束标签
  assert.equal((html.match(/<\/script>/gi) || []).length, 4, '只有 4 个真正的 </script>');
  assert.equal(scripts.length, 4);
  const data = JSON.parse(scripts.find(m => m[1] === 'application/json')[2]);
  assert.deepEqual(data.topics.map(t => t.id).sort(), ids);
  assert.ok(html.includes(`独立 App：${ids.length} 个逐帧核验的反应机理专题`), '页面描述里的专题数');
  assert.match(html, /id="r-draw"/);
  assert.match(html, /id="m-draw"/);
  const views = html.slice(html.indexOf('<body>'), html.indexOf('<template id="rs-sources">'));
  const labels = views.replace(/<[^>]*>/g, ' ');
  assert.doesNotMatch(labels, /ReShiki|ChemDraw|NVKChem|Chython|RDKit/);
  assert.match(views, /id="home-draw"/);
  assert.match(views, /id="home-ethanol"/);
  assert.match(html, /prefers-reduced-transparency/);
  assert.doesNotMatch(html, /__ART_\w+__/);
  assert.match(html, /connect-src .*none/);
  // Both Rust binaries and their attribution travel with the HTML, including file://.
  const payload = key => {
    const marker = '<template id="rs-' + key + '">';
    const start = html.indexOf(marker);
    assert.ok(start > 0);
    return gunzipSync(Buffer.from(html.slice(start + marker.length, html.indexOf('</template>', start)), 'base64'));
  };
  for (const key of ['editor', 'worker']) {
    const binary = payload(key);
    assert.equal(binary.readUInt32LE(0), 0x6d736100);
    assert.ok(WebAssembly.validate(binary));
    if (key === 'editor') {
      assert.ok(binary.includes(Buffer.from('OCG 2D  molecular drawing editor')));
      assert.ok(binary.includes(fs.readFileSync(path.join(root, 'app/canvas-mark.png'))));
      assert.ok(!binary.includes(Buffer.from('About ReShiki')));
    }
  }
  const modules = JSON.parse(payload('sources'));
  assert.match(modules['editor.js'], /globalThis.ocgWorkerURL/);
  assert.match(modules['worker.js'], /unpack\(workerBytes\)/);
  new vm.Script(modules['worker.js']);
  const notices = payload('licenses').toString();
  assert.match(notices, /Ameyanagi and ReShiki contributors/);
  assert.match(notices, /THIRD-PARTY-NOTICES.txt/);
  for (const t of data.topics) {
    assert.match(t.html, /^<!doctype html>/i, t.id);
    assert.doesNotMatch(t.html, /src="\.\//, `${t.id} 的相对图片已内联`);
    assert.match(t.checks, /^\d+\/\d+/);
    assert.ok(t.cover.includes('<svg'), `${t.id} 有封面`);
  }
  assert.deepEqual(data.topics.filter(t => t.cdxml).map(t => t.id).sort(), specTopics(root));
  for (const m of scripts.filter(m => !m[1])) new vm.Script(m[2]);
  // 联网功能：模块与设置页都在，开关默认关；模型起草用的格式说明来自 Skill 的 references
  assert.match(html, /root\.OCGOnline = \{/);
  assert.match(html, /id="view-settings"/);
  assert.match(html, /<input type="checkbox" id="set-lk" aria-label="[^"]+">/, '联网查询默认关闭');
  assert.match(html, /<input type="checkbox" id="set-ai" aria-label="[^"]+">/, '模型 API 默认关闭');
  assert.match(data.aiGuide, /# 机理规格（spec）格式/);
  assert.match(data.aiGuide, /弯箭头约定/);
});

test('macOS 外壳：main.swift 能通过类型检查', { skip: process.platform !== 'darwin' || spawnSync('xcrun', ['--find', 'swiftc']).status !== 0 }, () => {
  execFileSync('xcrun', ['swiftc', '-typecheck', '-swift-version', '5', '-parse-as-library', '-target', `${process.arch === 'arm64' ? 'arm64' : 'x86_64'}-apple-macos13.0`, path.join(root, 'app/macos/main.swift')], { stdio: 'pipe' });
  const plist = fs.readFileSync(path.join(root, 'app/macos/Info.plist'), 'utf8');
  assert.match(plist, /<key>CFBundleShortVersionString<\/key><string>__VERSION__<\/string>/);
  // 只为本机放开 http；不许任意加载
  assert.match(plist, /<key>NSAllowsLocalNetworking<\/key><true\/>/);
  assert.doesNotMatch(plist, /NSAllowsArbitraryLoads/);
  // 数据库查询的白名单只有 OPSIN 与 PubChem
  const swift = fs.readFileSync(path.join(root, 'app/macos/main.swift'), 'utf8');
  const hosts = [...swift.matchAll(/if host == "([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(hosts, ['www.ebi.ac.uk', 'pubchem.ncbi.nlm.nih.gov']);
});
