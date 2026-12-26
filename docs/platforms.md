# 接入各家 AI 平台

同一个引擎提供两种接入方式：

- **MCP 服务器**（`mcp/server.mjs`）：所有支持 MCP 的客户端都能用。零依赖，只要 Node ≥ 18。
- **Agent Skill**（`skills/organic-chemistry-graph/`）：支持 `SKILL.md` 的智能体（Claude Code、Codex、Cursor、Gemini CLI、Trae、Qoder……）直接读规则、跑脚本。

> 以下配置核对自各平台 2026 年 11 月的官方文档（链接附在每节末尾）。标 **未核实** 的是官方文档没写清楚、需要你在界面里确认的地方。

## 0. 准备

```bash
git clone https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction.git
cd Organic-Chemistry-Reaction
node tools/install.mjs            # 安装 skill，并打印本机绝对路径的 MCP 配置
```

`install.mjs` 默认把 skill 复制到 `~/.claude/skills/` 与 `~/.agents/skills/`（覆盖 Claude Code、Cursor、Cline、Codex、Gemini CLI、Zed、Kimi Code）；加 `--all` 会再装到本机已安装的其他平台目录（Trae、通义灵码、Qoder、CodeBuddy、Windsurf、Copilot……）。它只复制 skill、**不改任何 MCP 配置文件**，MCP 配置由你按下面粘贴。

- `--dry-run` 逐个目标列出真正运行时会怎样：新装、替换已有安装（其中的本地改动会丢失），或跳过（目录属于别的 skill；或者解析符号链接后就是仓库里的源目录，例如你把 `~/.agents/skills` 链接到了仓库的 `skills/`——这种情况不会删除也不会复制）。
- 替换是先完整复制到同级临时目录再换上去，复制失败时原有安装不变。
- `--output-dir` 写相对路径或 `~/…` 也可以（`--output-dir=目录` 也行），打印的配置里一律换成绝对路径（MCP 客户端启动服务器时的工作目录并不确定）。
- 参数先整体检查一遍再动手：未知选项（比如拼错的 `--dryrun`）、多余的参数、缺值或空值（`--output-dir` 后面什么都没写）、同一选项写两次、未知平台、`--all` 与 `--target` 同时出现，都只报错退出（退出码 1），不装任何东西、不打印配置。`--help` 列出全部选项。
- 打印的命令行里，路径和取值都加了单引号，含空格、中文、`&`、`(`、`$` 的路径可以直接粘贴到 bash / zsh。
- **Windows（PowerShell）**：在 Windows 上运行时，默认按 PowerShell 的规则打印：单引号，内部的 `'` 写成 `''`（PowerShell 把弯引号 `‘` `’` 也当单引号，同样双写）；`claude` / `codex` 命令里的 `--` 写成 **带引号的 `'--'`**。原因：npm 全局安装的 `claude`、`codex` 在 Windows 上是 `.ps1` 包装脚本（`& node cli.js $args`），PowerShell 调用脚本时把裸的 `--` 当成自己的“参数结束”记号吞掉，claude 收不到它，会报 `missing required argument 'commandOrUrl'`；带引号的 `'--'` 是普通字符串，会原样传过去。自己手敲文档里的命令时也这样写，例如：
  ```powershell
  claude mcp add --scope user organic-chemistry-graph --env 'OCG_OUTPUT_DIR=D:\OCG' '--' node 'D:\Organic-Chemistry-Graph\mcp\server.mjs'
  ```
  也可以改用 `claude.cmd mcp add …`（`.cmd` 按外部程序调用，裸 `--` 不会被吞）。cmd.exe 不认单引号，请换成双引号（`--` 不用加引号）。在 WSL、Git Bash 里运行或要给别的机器打印时，用 `--shell posix` / `--shell powershell` 指定按哪种 shell 打印。命令行粘贴有问题时，直接用下面的 JSON 配置最稳。

下文 `/ABS/PATH` 指仓库的绝对路径（`install.mjs` 会打印出来）。环境变量：

| 变量 | 作用 |
|---|---|
| `OCG_OUTPUT_DIR` | 生成的 HTML / SVG 写到哪里（默认 `~/OrganicChemistryGraph`）。工具参数 `output_path` / `save_path` 必须落在这个目录里：相对路径以它为基准；指到目录外的绝对路径、`..`、经符号链接逃出去的写法都会被拒绝 |
| `OCG_CHEMDRAW_CDX` | 可选。合并进来的 ChemDraw Skill 的 `cdx.py` 路径。未设置时依次查找仓库里的 `chemdraw/skill/chemdraw/scripts/cdx.py`、`~/.claude/skills/chemdraw`、`~/.agents/skills/chemdraw`。本地 stdio 的 `export_cdxml`（`check: true`）与 `read_structure_file` 使用；导出 CDXML 本身不需要 |
| `OCG_CHEMDRAW_PYTHON` | 可选。运行 `cdx.py` 的 Python（默认 `python3`，Windows 为 `python`）；`cdx.py` 会自行切换到 ChemDraw Skill 的运行环境（`npm run chemdraw:install` 安装） |
| `OCG_NVKCHEM_PYTHON` | 可选。指向装有 `nvkchem==1.0.6` 的 Python ≥ 3.10 可执行文件。本地 stdio 的 `render_structure` 和 `build_mechanism_page` 支持传 `"renderer": "nvkchem"`。默认 `ocg` 无需 Python，HTTP / SSE 只支持 `ocg` |
| `OCG_RDKIT_PYTHON` | 可选。指向装有 `rdkit` 的 Python ≥ 3.10 可执行文件，供立体检查和研究工作流使用。需要映射或 NMR 时在同一环境安装对应扩展 |
| `OCG_ALLOW_ANY_PATH` | `1` 时允许 `output_path` / `save_path` 指向 `OCG_OUTPUT_DIR` 以外（只建议本机 stdio 使用） |
| `OCG_TOKEN` | HTTP 模式的访问令牌：请求头 `Authorization: Bearer <令牌>`，或者地址里带 `?token=<令牌>`（给不能自定义请求头的平台用，见第 4 节）。除健康检查 `/`、`/health` 外，`/mcp`、`/sse`、`/messages` 都要过令牌（设了令牌时，不带令牌访问健康检查只回 `{"ok":true}`）。**暴露到公网时必须设置** |
| `OCG_HTTP_WRITE` | `1` 时 HTTP 模式也写文件（默认远程模式只把 HTML / SVG 放在返回结果里） |
| `OCG_ALLOWED_HOSTS` | **没设 `OCG_TOKEN` 时** HTTP 模式接受的 `Host`，逗号分隔：`mcp.example.com`、`*.trycloudflare.com`（任意子域名）、`host:8443`（限定端口）；`*` 表示不检查。没设令牌、监听本机地址（默认 `127.0.0.1`）时，默认只接受 `127.0.0.1` / `localhost` / `[::1]` 加本端口，其余返回 403 `forbidden host`（防 DNS 重绑定）；监听非本机地址（如 `--host 0.0.0.0`）又没设本变量时不检查。**设了 `OCG_TOKEN` 就完全不检查 `Host`**（重绑定的网页拿不到令牌），本变量不起作用。经隧道 / 反向代理访问时见第 4 节 |
| `OCG_TOOL_TIMEOUT_MS` | 单次重计算工具（`analyze_molecule`、`analyze_functional_groups`、`compare_molecules`、`render_structure`、`check_reaction`、`classify_reaction`、`research_reaction`、`verify_mechanism`、`build_mechanism_page`）的时限，毫秒，默认 `15000`；不是正数时按默认。这些工具在 worker 线程里跑，超时就终止那个线程、返回错误（`isError`），健康检查和别的请求不受影响（运行时建不了 worker 线程时退回主线程计算，此时没有时限）。机器慢、确实要算大分子时调大 |
| `OCG_ALLOWED_ORIGINS` | 允许跨域调用的浏览器来源，逗号分隔（如 `https://app.example.com`）；`*` 表示任意来源。默认只放行本机来源（`http(s)://` 加 `localhost`、`*.localhost`、`127.x.x.x`、`[::1]`，任意端口），其余带 `Origin` 头的请求返回 403 `forbidden origin`。不带 `Origin` 的请求（命令行客户端、平台的服务器端连接器）不受影响 |
| `OCG_OFFLINE` | `1` 时禁用所有外部联网查询工具（`name_to_smiles`、`lookup_compound`、`get_compound_safety`、`search_similar_compounds`），仅使用本地零依赖引擎 |
| `OCG_NET_TIMEOUT_MS` | 外部开源化学服务（OPSIN / PubChem）单次请求超时毫秒数，默认 `10000`（不是正数时回退默认） |
| `OCG_PUBCHEM_BASE` | 自定义 PubChem REST 基础地址（默认 `https://pubchem.ncbi.nlm.nih.gov/rest`），可用于内网镜像或本地测试 |
| `OCG_OPSIN_BASE` | 自定义 EMBL-EBI OPSIN 基础地址（默认 `https://www.ebi.ac.uk/opsin/ws`），可用于内网镜像或本地测试 |
| `OCG_NODE` | 只对 pip 安装的命令（`organic-chemistry-reaction-mcp`、`ochem`）有效：用哪个 Node（≥ 18）运行服务器。未设置时依次用 PATH 里的 `node`、`pip install "organic-chemistry-reaction[node]"` 装上的 Node |

### 三种传输

| 传输 | 启动 | 地址 | 谁用 |
|---|---|---|---|
| stdio | `node /ABS/PATH/mcp/server.mjs` | — | 本机客户端（绝大多数） |
| Streamable HTTP | `node mcp/server.mjs --http --port 8848` | `http://127.0.0.1:8848/mcp` | 远程 / 网页平台 |
| HTTP + SSE（旧版） | 同上 | `http://127.0.0.1:8848/sse` | Dify 旧版、魔搭、部分国内平台 |

`--host 0.0.0.0` 才会监听外网；网页平台（claude.ai、ChatGPT、扣子）要求 **公网 HTTPS 域名**，见第 4 节。

### 写文件与输入上限

- **不覆盖已有文件**：`build_mechanism_page` 与 `render_structure`（`save_path`）遇到同名文件默认报错、原文件不动；确认要覆盖时传 `overwrite: true`（先写同目录临时文件再改名替换，不会顺着符号链接改到别处，也不会留下写了一半的文件）。输出路径的限制见上表 `OCG_OUTPUT_DIR`。
- **输入上限**（超出时工具直接返回错误，不开始计算）：单个 SMILES ≤ 500 个字符、`check_reaction` ≤ 65,536 个字符，其他单条反应 SMILES ≤ 2000 个字符；`render_structure` 与机理规格里的单个分子 ≤ 150 个原子（含显式写出的 H；`analyze_molecule`、`check_reaction` 不受绘图上限约束）；机理规格 JSON ≤ 1,000,000 个字符、≤ 60 帧，每帧 `species` / `hidden` / `enter` / `exit` 各 ≤ 30 个、弯箭头 ≤ 60 根，整份规格的原子总数 ≤ 4000，绘制规模 Σ（每帧每个物种每个连通分量的原子数²）≤ 50,000（Fischer 示例约 400）。HTTP 模式另有：请求体 ≤ 4 MB（超出返回 413），JSON-RPC 批量请求 ≤ 50 条。输入不大但算起来慢的（如很多稠合芳环）由 `OCG_TOOL_TIMEOUT_MS` 兜底；等着算的重计算调用超过 64 个时直接返回“服务器正忙”。

### 通用 JSON（大多数客户端都是这个形状）

```json
{
  "mcpServers": {
    "organic-chemistry-graph": {
      "command": "node",
      "args": ["/ABS/PATH/mcp/server.mjs"],
      "env": { "OCG_OUTPUT_DIR": "/你想放 HTML 的目录" }
    }
  }
}
```

---

## 1. 美国 / 国际平台

### Claude Desktop
配置文件：Settings → Developer → Edit Config（macOS `~/Library/Application Support/Claude/claude_desktop_config.json`，Windows `%APPDATA%\Claude\claude_desktop_config.json`）。粘贴上面的通用 JSON，重启。远程服务器不写在这个文件里，走 claude.ai 的自定义连接器（第 4 节）。
<https://modelcontextprotocol.io/docs/develop/connect-local-servers>

### Claude Code
```bash
claude mcp add --scope user organic-chemistry-graph --env OCG_OUTPUT_DIR=/你的目录 -- node /ABS/PATH/mcp/server.mjs
# 远程：
claude mcp add --scope user --transport http organic-chemistry-graph https://你的域名/mcp --header "Authorization: Bearer <OCG_TOKEN>"
```
**名字要写在 `--env` / `--header` 前面。** 这两个选项都能跟多个值，会一直吃到下一个以 `-` 开头的参数为止：写成 `--env KEY=value organic-chemistry-graph -- …` 时名字被当成第二个环境变量，报错 “Invalid environment variable format”。stdio 用 `--` 把命令隔开，远程把 `--header` 放在最后。**Windows PowerShell 里 `--` 要写成 `'--'`**（npm 装的 `claude.ps1` 会吞掉裸的 `--`，见第 0 节），或者改用 `claude.cmd`。Skill：`~/.claude/skills/organic-chemistry-graph/`（`install.mjs` 已装）。
<https://code.claude.com/docs/en/mcp>

### claude.ai（网页 / 手机）
- MCP：Customize → Connectors → Add custom connector，填公网 HTTPS 地址 `https://你的域名/mcp?token=<OCG_TOKEN>`（自定义连接器只支持 OAuth 或无认证，发不了静态请求头，所以令牌写在地址里，见第 4 节）。**必须是 443 端口**，不支持自定义端口；免费版只能加 1 个。
- Skill：`npm run pack:skill` 生成 `dist/organic-chemistry-graph.zip`，在 Customize → Skills → Upload a skill 上传（需在 Settings → Capabilities 打开 “Create and edit files”）。网页沙箱里能跑 `node scripts/ochem.mjs`。
<https://support.claude.com/en/articles/11175166> · <https://support.claude.com/en/articles/12512180>

### ChatGPT
chatgpt.com → 插件 / Connectors → Add custom MCP server，填公网 HTTPS 地址（SSE 或 Streamable HTTP 都可）。不接受 localhost；认证只支持 OAuth 或无认证，**不支持静态 Bearer 令牌**——认证选 “无”，把令牌写进地址：`https://域名/mcp?token=<OCG_TOKEN>`（SSE：`https://域名/sse?token=<OCG_TOKEN>`）。服务器本身就认 `?token=`，不需要另配反向代理。本服务器提供 ChatGPT 深度研究要求的 `search` / `fetch` 两个工具。哪些套餐 / 是否需要开发者模式：各来源说法不一，**未核实**。
<https://developers.openai.com/api/docs/guides/custom-mcp-server.md>

### OpenAI Codex CLI
`~/.codex/config.toml`：
```toml
[mcp_servers.organic-chemistry-graph]
command = "node"
args = ["/ABS/PATH/mcp/server.mjs"]

[mcp_servers.organic-chemistry-graph.env]
OCG_OUTPUT_DIR = "/你的目录"
```
或 `codex mcp add organic-chemistry-graph --env OCG_OUTPUT_DIR=/你的目录 -- node /ABS/PATH/mcp/server.mjs`（Codex 的 `--env` 一次只取一个值，顺序不敏感；名字写在最前面最稳；PowerShell 里同样把 `--` 写成 `'--'`）。远程：`codex mcp add organic-chemistry-graph --url https://你的域名/mcp --bearer-token-env-var OCG_TOKEN`，即 `url = "https://你的域名/mcp"` 加 `bearer_token_env_var = "OCG_TOKEN"`（只支持 Streamable HTTP）。Skill：`~/.agents/skills/`。
<https://learn.chatgpt.com/docs/extend/mcp> · <https://learn.chatgpt.com/docs/build-skills>

### Cursor
`~/.cursor/mcp.json`（全局）或 `.cursor/mcp.json`（项目），通用 JSON。远程：`{"url": "https://…/mcp", "headers": {"Authorization": "Bearer …"}}`。Skill：Cursor 会读 `~/.claude/skills`、`.agents/skills`、`.cursor/skills`。
<https://cursor.com/docs/context/mcp> · <https://cursor.com/docs/skills>

### VS Code / GitHub Copilot
`.vscode/mcp.json`（注意键名是 `servers`，且要写 `type`）：
```json
{
  "servers": {
    "organic-chemistry-graph": {
      "type": "stdio",
      "command": "node",
      "args": ["/ABS/PATH/mcp/server.mjs"],
      "env": { "OCG_OUTPUT_DIR": "/你的目录" }
    }
  }
}
```
远程：`{"type": "http", "url": "…/mcp", "headers": {…}}`。这个格式计划 2027 年 2 月移除，新格式是 `~/.copilot/mcp-config.json` 里的 `mcpServers`（通用 JSON）。Skill：`~/.copilot/skills/` 或项目 `.github/skills/`。
<https://code.visualstudio.com/docs/agents/reference/mcp-configuration> · <https://code.visualstudio.com/docs/agent-customization/agent-skills>

### Windsurf（Devin Desktop）
`~/.config/devin/mcp_config.json`（旧版 `~/.codeium/windsurf/mcp_config.json`），通用 JSON。远程：`{"url": "…", "transport": "http", "headers": {…}}`。Skill：`~/.codeium/windsurf/skills/`。
<https://docs.devin.ai/cli/extensibility/mcp/configuration.md> · <https://docs.windsurf.com/windsurf/cascade/skills>

### Gemini CLI
```bash
gemini mcp add --scope user organic-chemistry-graph node /ABS/PATH/mcp/server.mjs --env OCG_OUTPUT_DIR=/你的目录
```
`-e` / `--env` 是数组参数，会把后面不以 `-` 开头的词全吞进去：写在名字前面时，名字和命令都会被当成环境变量。所以放在最后。或在 `~/.gemini/settings.json` 写通用 JSON。远程：Streamable HTTP 用 `"httpUrl"`，SSE 用 `"url"`。Skill：`~/.gemini/skills/`（= `~/.agents/skills/`）。
<https://geminicli.com/docs/tools/mcp-server/> · <https://geminicli.com/docs/cli/skills/>

### Cline
MCP Servers → Configure（CLI：`~/.cline/data/settings/cline_mcp_settings.json`），通用 JSON。远程要写 `"type": "streamableHttp"`，不写会当成 SSE。Skill：`~/.cline/skills/`，也读 `~/.claude/skills/`。
<https://docs.cline.bot/mcp/connecting-to-a-remote-server> · <https://docs.cline.bot/customization/skills>

### Zed
settings.json：
```json
{ "context_servers": { "organic-chemistry-graph": { "command": "node", "args": ["/ABS/PATH/mcp/server.mjs"], "env": { "OCG_OUTPUT_DIR": "/你的目录" } } } }
```
Skill：`~/.agents/skills/`。
<https://zed.dev/docs/ai/mcp> · <https://zed.dev/docs/ai/skills.html>

### LM Studio（本地模型：Qwen、DeepSeek、GLM、Llama……）
Program → Install → Edit mcp.json（`~/.lmstudio/mcp.json`），通用 JSON。`env` 是否生效 **未核实**——不生效时 HTML 会写到默认的 `~/OrganicChemistryGraph`。不支持 Skill。
<https://lmstudio.ai/docs/app/mcp>

---

## 2. 中国平台

### Trae / Trae CN（字节跳动）
设置 → MCP → 添加 → 手动配置，粘贴通用 JSON；项目级打开 “Enable Project MCP” 后写 `.trae/mcp.json`。远程：`{"url": "…", "headers": {…}}`。Skill：`~/.trae/skills/`（国际版）、`~/.trae-cn/skills/`（国内版），项目 `.trae/skills/` 或 `.agents/skills/`。
<https://docs.trae.ai/ide/add-mcp-servers> · <https://docs.trae.ai/ide/skills>

### 通义灵码 Lingma（阿里）
头像 → 设置 → MCP 工具 → ＋ → 手动添加或从配置文件导入，通用 JSON。官方只写了 stdio 与 SSE（远程用 `/sse`）。Skill：`~/.lingma/skills/`。
<https://help.aliyun.com/en/lingma/guide-for-using-mcp> · <https://help.aliyun.com/zh/lingma/user-guide/skills>

### Qoder（阿里）
设置（⌘⇧,）→ MCP → ＋ Add，写入 `~/.qoder/settings.json` 的 `mcpServers`，通用 JSON。远程：`{"type": "sse", "url": "…/sse"}`，Streamable HTTP 会自动识别。Skill：`~/.qoder/skills/`。
<https://docs.qoder.com/user-guide/chat/model-context-protocol> · <https://docs.qoder.com/cli/Skills>

### CodeBuddy（腾讯）
IDE：设置 → MCP → 添加 MCP；CLI：`~/.codebuddy/.mcp.json`，通用 JSON 外加 `"type": "stdio"`。远程：
```bash
codebuddy mcp add --scope user --transport http organic-chemistry-graph https://你的域名/mcp
```
Skill：`~/.codebuddy/skills/`。
<https://www.codebuddy.ai/docs/zh/cli/mcp> · <https://www.codebuddy.ai/docs/cli/skills>

### 文心快码 Comate（百度）
`~/.comate/mcp.json` 或项目 `.comate/mcp.json`，通用 JSON 外加 `"type": "stdio"`；远程 `"type": "streamableHttp"` + `url` + `headers`。Zulu 只支持项目级配置。Skill 支持情况 **未核实**——不支持时把 `skills/organic-chemistry-graph/SKILL.md` 的内容贴进规则文件即可。
<https://cloud.baidu.com/doc/COMATE/s/Ymir0x2ye>

### Kimi Code CLI（月之暗面）
`~/.kimi-code/mcp.json` 写通用 JSON，或在 TUI 里 `/mcp-config`。远程：`url`（默认 HTTP），SSE 加 `"transport": "sse"`。Skill：`~/.kimi-code/skills/` 或 `~/.agents/skills/`。
<https://www.kimi.com/code/docs/en/kimi-code-cli/customization/mcp.html>

### 智谱 GLM（Z.ai）
最常见的用法是 Claude Code 接 GLM：在 `~/.claude/settings.json` 的 `env` 里设 `ANTHROPIC_BASE_URL=https://open.bigmodel.cn/api/anthropic`（国际版 `https://api.z.ai/api/anthropic`）与 `ANTHROPIC_AUTH_TOKEN`，然后按上面 Claude Code 一节添加 MCP 与 Skill。
<https://docs.bigmodel.cn/cn/coding-plan/tool/claude>

### DeepSeek / 通义千问 / 豆包 / MiniMax 等模型
这些模型本身没有官方 MCP 客户端（DeepSeek **未核实**；豆包桌面端的 MCP 连接器只有第三方教程，**未核实**）。用支持 MCP 的客户端接它们的 API：Cherry Studio、LM Studio、Cline、Trae、CodeBuddy 等都可以选这些模型。MiniMax Code（`mcode`）：`~/.minimax/mcp.json`，`type` 可为 stdio / http / sse。
<https://code.minimax.io/docs/code/agents/mcp.md>

### Cherry Studio（可接 DeepSeek、Qwen、Kimi、GLM、豆包等 API）
设置 → MCP → 添加 → 从 JSON 导入（通用 JSON），类型选 stdio；远程类型选 `streamableHttp` 填 `…/mcp`，或 `sse` 填 `…/sse`。导入 JSON 时远程地址字段叫 `url` 还是 `baseUrl` **未核实**——用界面手动添加最稳。
<https://docs.cherry-ai.com/advanced-basic/mcp/config>

### Dify
工具 → MCP → 添加 MCP 服务（HTTP）：URL 填 `https://你的域名/mcp`，在 Headers 里加 `Authorization: Bearer <OCG_TOKEN>`。Dify 只接 HTTP，不支持 stdio。
<https://docs.dify.ai/en/use-dify/build/mcp.md>

### 扣子 Coze
资源库 → ＋资源 → 插件 → 类型选 MCP，填插件 URL 与请求头。**必须是 HTTPS 域名，不能是 IP**；支持哪种传输 **未核实**（先试 `/mcp`，不行换 `/sse`）。
<https://docs.coze.cn/guides_create_a_plugin_based_on_mcp>

### 阿里云百炼
- 远程接入：MCP 管理 → 创建 MCP 服务 → 填地址，`{"type": "streamableHttp", "url": "https://你的域名/mcp"}` 或 `{"type": "sse", "url": "https://你的域名/sse"}`（类型和路径要对应：SSE 类型填了 `/mcp` 会得到 405，streamableHttp 类型填了 `/sse` 会得到 404）。
- 脚本部署：百炼只允许 `npx` / `uvx` 命令，需要先把 `mcp/` 发布到 npm（`npx -y organic-chemistry-graph-mcp`）。**目前还没有发布到 npm。**
<https://help.aliyun.com/zh/model-studio/custom-mcp>

### 魔搭 ModelScope MCP 广场
魔搭是 MCP 的托管与注册平台，不是客户端：创建 MCP 服务 → 可托管部署，托管后得到一个 SSE 地址，再把它填进上面任意客户端。托管部署同样需要 npm 包。
<https://modelscope.cn/docs/mcp/create>

---

## 3. 不支持 MCP 也不支持 Skill 的环境

把 `skills/organic-chemistry-graph/SKILL.md` 和 `references/conventions.md`、`references/spec-format.md` 贴进该平台的系统提示 / 规则文件（`AGENTS.md`、`.cursorrules`、项目说明等），让 AI 按规格写 JSON，你在本机跑：

```bash
node skills/organic-chemistry-graph/scripts/ochem.mjs verify spec.json
node skills/organic-chemistry-graph/scripts/ochem.mjs page   spec.json -o out.html
```

## 4. 把服务器放到公网（claude.ai、ChatGPT、扣子、Dify 云版、百炼远程）

网页平台连不到你电脑上的 `127.0.0.1`。最简单的是临时隧道：

```bash
export OCG_TOKEN="$(openssl rand -hex 24)"      # 公网上一定要设
node mcp/server.mjs --http --port 8848 &
cloudflared tunnel --url http://127.0.0.1:8848  # 得到 https://xxxx.trycloudflare.com
```

隧道和反向代理会把公网域名原样作为 `Host` 转发过来（`Host: xxxx.trycloudflare.com`）。设了 `OCG_TOKEN` 时服务器接受任何 `Host`——每个请求都要过令牌，DNS 重绑定的网页拿不到令牌——所以上面三行就够了。没设令牌时（只适合内网里的反向代理；放到公网一定要设令牌），不认识的 `Host` 一律 403 `forbidden host`，二选一：

- 把代理对外的域名加进白名单：`export OCG_ALLOWED_HOSTS='mcp.lan.example'`（可写多个，逗号分隔；`*.example.com` 匹配任意子域名），再启动服务器；
- 让代理把 `Host` 改写回本机：Nginx 写 `proxy_set_header Host 127.0.0.1:8848;`，cloudflared 加 `--http-host-header 127.0.0.1:8848`。

claude.ai、ChatGPT、Dify 等的连接器从它们自己的服务器发请求，通常不带浏览器的 `Origin` 头，不需要配 `OCG_ALLOWED_ORIGINS`；直接在浏览器网页里用 JavaScript 调这个服务器时，才要把那个网页的来源加进去。连接时若得到 403 `forbidden origin`，把报错里给出的来源加进 `OCG_ALLOWED_ORIGINS` 再重启。

然后按平台能不能自定义请求头二选一：

| 平台 | 地址 | 令牌 |
|---|---|---|
| 能加请求头（Dify、Cursor、Codex、VS Code、Cline、Claude Code、百炼……） | `https://xxxx.trycloudflare.com/mcp`（或 `/sse`） | 请求头 `Authorization: Bearer <OCG_TOKEN>` |
| 只能填一个 URL（claude.ai、ChatGPT 等：认证选 “无” / “No auth”） | `https://xxxx.trycloudflare.com/mcp?token=<OCG_TOKEN>`（或 `/sse?token=<OCG_TOKEN>`） | 写在地址里；SSE 时服务器会把它带进返回的 `/messages` 地址 |

注意：

- 写在地址里的令牌会出现在平台的连接器配置和沿途的访问日志里：用足够长的随机串，不用了就换一个 `OCG_TOKEN` 重启。平台是否原样保留地址里的查询参数，以界面实测为准；不保留时，再退回到在反向代理上做路径密钥（如 `https://域名/<随机串>/mcp`）。
- HTTP 模式默认 **不写本机文件**：`build_mechanism_page` 把整页 HTML 放在返回结果里，由客户端保存。确实要写服务器磁盘时设 `OCG_HTTP_WRITE=1`；写入同样限制在 `OCG_OUTPUT_DIR` 之内，同名文件要传 `overwrite: true` 才覆盖。
- **只有 Streamable HTTP（`/mcp`）是无状态的**：每个 POST 自成一体，可以放在任意反向代理、多实例负载均衡或无服务器平台后面。旧版 SSE（`GET /sse` + `POST /messages`）不是：会话记在进程内存里，`/messages?sessionId=…` 必须打到建立这条 `/sse` 连接的同一个进程（打到别的实例会得到 404 “unknown sessionId”），而且 `GET /sse` 要一直保持连接。所以 SSE 只能单实例部署（或在负载均衡上开粘性会话），不适合无服务器平台；平台两种都支持时用 `/mcp`。
- `GET /` 是健康检查。

## 5. 工具一览

本地 stdio 提供 24 个工具。HTTP 和 SSE 提供其中 23 个，不含研究工作流；`read_structure_file` 在远程只收 `text`，不读服务器上的文件。

| 工具 | 作用 |
|---|---|
| `analyze_molecule` | SMILES → 分子式、分子量、不饱和度、电子总数、逐原子电子账与价键错误 |
| `analyze_functional_groups` | 30+ 官能团识别、Ertl TPSA、HBD/HBA、Lipinski、杂化、潜在立体中心、教学参考 IR 与 pKa |
| `compare_molecules` | 半径-2 Morgan 指纹 Tanimoto 相似度、同分异构/同系物判定、物化与官能团差异 |
| `render_structure` | SMILES → 骨架式 SVG（追踪圈、孤对、⊕/⊖） |
| `check_reaction` | 核对元素、同位素、电荷、电子与映射号守恒，列出净键变化和原子状态变化。默认尝试离线映射，传 `auto_map: false` 可关闭推断 |
| `balance_reaction` | 反应配平：求系数，缺小分子时给出建议，可按酸 / 碱介质配氧化还原半反应 |
| `classify_reaction` | 20 类离线教学模型、相似样例和拒判原因 |
| `research_reaction` | 仅 stdio。RDKit 结构、键变化和构型复核，可选 Chython 自动映射与 ReShiki NMR 预测 |
| `check_stereochemistry` | RDKit 比较映射中心与双键立体化学 |
| `export_cdxml` | 从分子或逐帧机理导出可编辑 ChemDraw 文件 |
| `suggest_arrows` | 由规格里相邻两帧推出弯箭头，并列出同样对得上的其他写法 |
| `draft_mechanism` | 把 `帧1>>帧2>>帧3` 形式的映射 SMILES 变成带箭头的规格草稿 |
| `read_structure_file` | 读 MOL / SDF / RXN：本机给 `path` 或 `text`，远程给 `text`。CDXML / CDX / Office 文件仅 stdio，由 ChemDraw Skill 读回 |
| `verify_mechanism` | 逐帧核验机理规格（含弯箭头推出的键级变化与电子对去向；键 → 别的原子要写成 `to: [端点, X]`） |
| `build_mechanism_page` | 生成单文件离线机理页 |
| `name_to_smiles` | 开源 EMBL-EBI OPSIN + NCBI PubChem 名称转 SMILES（自动经本地引擎复算核验） |
| `lookup_compound` | 查询 PubChem 化合物属性（CID、IUPAC 名、XLogP、TPSA、别名等）+ 本地官能团核验 |
| `get_compound_safety` | 查询 PubChem PUG View GHS 安全分类（信号词、象形图、H 危险说明、P 防范代码） |
| `search_similar_compounds` | PubChem 2D 结构相似化合物检索 + 本地 Morgan Tanimoto 对照 |
| `list_topics` / `get_topic` | 库里已有的专题 |
| `search` / `fetch` | 专题检索（ChatGPT 连接器 / 深度研究要求的接口） |
| `get_style_guide` | 绘图约定 + 规格格式 + 完整示例 |

对两侧都没有编号的守恒反应，如 `{"reaction":"CBr.[OH-]>>CO.[Br-]"}`，`check_reaction` 会尝试在本地计算原子对应关系。已有编号即使不完整也会保留。读取 `center.mapping.source` 区分输入给定的 `provided`、近似推断的 `inferred` 和缺少映射的 `none`。`center.status: "complete"` 只说明两侧图中的全部原子都有对应且反应守恒。每侧最多 2048 个显式原子，仍受输入长度与搜索预算限制。`symmetryCollapsed` 表示已合并对称等价方案。推断结果仍需复核，尤其要留意 `ambiguous` 和 `truncated`。参见 [反应中心与原子映射](../mcp/README.md#反应中心与原子映射)。

另有 3 个内置 prompts（`draw_mechanism`、`spectroscopy_and_structure`、`lab_safety_prep`）与资源 `ocg://guide/*`、`ocg://topics/{id}`。工具参数只用最基本的 JSON Schema（无 `oneOf` / `$ref` / `default`），机理规格既可以传对象 `spec`，也可以传字符串 `spec_json`，适配对嵌套参数支持不好的平台。

---

## 6. 开源化学服务与生态配合

本服务器以零依赖方式直接吸收并集成了两类开源化学能力：

1. **内置零依赖计算与标准公共服务**：
   - **算法层（完全离线）**：Ertl–Rohde–Selzer TPSA（2000）、Hückel 4n+2 芳香环检测、30+ 有机官能团与共轭/环张力 IR 参考、Evans/Bordwell pKa 范围、Weisfeiler–Lehman 潜在立体中心、Morgan 圆形指纹 Tanimoto 相似度。
   - **免 Key 开源 API（可用 `OCG_OFFLINE=1` 关闭）**：EMBL-EBI **OPSIN**（算法解析系统 IUPAC 命名，能处理尚未被数据库收录的新化合物）与 NCBI **PubChem PUG REST / PUG View**（俗名/CAS 解析、XLogP、GHS 实验室安全信息、2D 相似结构库检索）。

2. **需要更重的 3D 构象或 ML 工作流时的外部开源 MCP 搭配**：
   若你的任务超出教学图解/机理核验（例如批量力场构象优化、QSAR 建模、BioAssay 靶点筛选），可以在同一个 MCP 客户端里并列配置以下社区开源项目：

| 开源项目 | 定位与强项 | 运行依赖 | 适用场景 |
|---|---|---|---|
| [`OSU-NLP-Group/ChemMCP`](https://github.com/OSU-NLP-Group/ChemMCP) | 合成预测与分子性质工具集 | Python + RDKit | 前向合成产物预测、BBBP / LogD 等模型预测 |
| [`tandemai-inc/rdkit-mcp-server`](https://github.com/tandemai-inc/rdkit-mcp-server) | RDKit 完整 Python 封装 | Python + RDKit | 3D 构象生成（ETKDG）、SDF/MOL 批量变换、SMARTS 复杂过滤 |
| [`molML/ChemLint`](https://github.com/molML/ChemLint) | 分子机器学习与骨架分析 | Python + RDKit | 10 步 SMILES 清洗、Bemis–Murcko 骨架、Tanimoto 聚类、QSAR 训练 |
| [`Augmented-Nature/PubChem-MCP-Server`](https://github.com/Augmented-Nature/PubChem-MCP-Server) | PubChem 深度数据库检索 | Node / Python | 大规模 BioAssay 生物活性、专利与毒理学记录遍历 |
