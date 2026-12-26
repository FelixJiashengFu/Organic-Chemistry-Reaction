# 内置绘图画布 · Embedded editor

## 从结构到反应分析

1. 从首页点「打开画布」可新建绘图或继续上次编辑。也可以在「分子工作台」选择「编辑结构」，或在「反应与对比」选择「编辑反应图」。研究包首页可以一键载入六个已核验示例的原始 RSK。
2. 用左侧面板画键、环或反应箭头。手绘反应需要在箭头的 Reaction roles 中设置反应物和产物。工具栏中的分子式、分子量或反应守恒与分类由本项目的 JavaScript 引擎计算。预览通常在停止编辑约半秒后更新。
3. 「核对反应」把反应 SMILES 送回工作台查看详细守恒问题、近邻与工作流选项。「分析分子」将分子 SMILES 送回描述符页面。仅传结构，不传画布坐标、文字、箭头及实验条件。自动分类只针对结构已知的反应两端。
4. 需要继续改图时导出 RSK。也可以导出 CDXML、CDX、SVG、PNG、MOL、RXN 或反应 SMILES。可用格式取决于当前图的内容。顶部「打开文件」接受不超过 8 MiB 的本地绘图或结构文件。
5. 点「返回工作台」会隐藏画布，当前页面内可以用「打开画布」恢复。重新加载或离开页面前先保存 RSK。浏览器本地存储和自动恢复能力因平台而异。

## 离线与兼容性

- 建议使用近期 Chromium 桌面浏览器，需支持 WebAssembly、WebGL 2 或 WebGPU、DecompressionStream 和 Web Worker。小屏可滚动画布。编辑器内部沿用上游英文界面，外层工具栏跟随项目的中文或英文设置。
- 单文件体积约 37 MB。引擎按需在内存中解压，不需要 CDN、Python 服务器、独立桌面编辑器 或额外的 npm 运行时依赖。画布文档禁止联网请求，关闭外部中文字体下载，部分中文标签可能缺字。联网查询使用工作台的独立入口。
- 本集成使用浏览器版。未打包桌面版 xTB、OrbMol 权重、Office 插件或系统级文件关联。研究包重算与自动原子映射仍使用 [Python 研究工作流](research.md)。
- 编辑器与 OCG 对结构的支持范围不同。无法传回时先保存原图，检查反应角色、价态与 SMILES。不能从一张净反应图自动还原逐步电子转移。

## Source and verification

The application vendors the original browser modules and compiled Rust WebAssembly from [ReShiki 0.18.0](https://github.com/Ameyanagi/ReShiki/tree/v0.18.0/packages/editor). The full desktop Rust workspace remains upstream. The source pin, archive integrity and update steps are recorded in [the vendor notes](../third_party/reshiki/README.md). Original ReShiki code uses the MIT option. Download the complete license and third-party notices in About. The research kit also includes them under `licenses/reshiki/`.

The application build verifies file hashes and rebases the worker factory and initialization hook for in-memory modules in `tools/embed-reshiki.mjs`. Before embedding, `tools/canvas-assets.mjs` verifies the uncompressed 0.18.0 editor digest and applies the OCG icon and fixed-width labels to a build copy of its static data. It verifies each resource and validates the resulting module. An upstream change needs a new review of those resources. The original files, license texts and attribution remain available separately. The editor document has a dedicated content security policy. `app/editor.js` manages loading, file transfer and preview timing. `app/app.js` supplies the OCG analysis callbacks. Only the two explicit transfer actions change the workbench input.

```bash
npm run check:reshiki
npm run build:app
node --test --test-concurrency=1 tests/app.test.mjs tests/i18n.test.mjs
```

With Playwright and its Chromium executable installed, run `node tools/check-reshiki-browser.mjs dist/app/Organic-Chemistry-Graph-2.10.0.html`. The same check accepts a research kit’s `app.html`. Set `CHROMIUM_PATH` to use a local Chromium executable. The test uses a separate offline browser context.

To rebuild just the kit UI from a trusted local kit with the identical wheel, append `--reuse dist/Reaction-Research-2.10.0 --out dist/Organic-Chemistry-Studio-2.10.0` to the packaging command. This checks stored hashes and embedded mechanism inputs. For new calculations, omit `--reuse` and choose a fresh output directory.
