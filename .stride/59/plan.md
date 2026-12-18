# 交接单 #59 从可移植包连接协议服务

## 执行者规则

- 只按本交接单的步骤做，只改「路径」里列出的文件。
- 遇到本单没定的选择（路径、命名、行为取舍）：停下并报告，不要自己决定，不要绕过。
- 不要改 `checks.json`。检查不过就改实现；检查本身有错就如实报告。
- 不提交、不推送、不升版本号、不写 `DEVLOG.md`（这些由主对话做）。
- 你的工作目录是 `D:\ProductDev\opencode-custom\.worktrees\task-59`（分支 `opencode/task-59-portable-mcp-b7e2`）。所有文件操作用这个目录下的绝对路径；shell 命令必须把 workdir 设成这个目录里的相应位置。不要碰 `D:\ProductDev\opencode-custom` 主检出，也不要切分支。
- 本机的 bun 不在 PATH 里，每条要跑 bun 或检查脚本的命令前先执行：`$env:PATH="D:\BleackBean-Env\bun\node_modules\bun\bin;$env:PATH"`。依赖已在这个工作目录装好。
- 完成后用简短中文汇报：做了什么、验证命令的输出、没做的事。

## 目标

任务 #57、#58 已让只有清单的可移植包被列出并带出技能。本任务让包根上的协议服务（MCP）配置在包启用时连上：读包根 `mcp.json` 和 `.mcp.json`，同名以 `mcp.json` 为准；本地命令和远程地址两种都能连；坏条目单独跳过，其他照连；包内相对路径只在包根范围内解析。

## 依据（已定，不得更改）

- 文件格式：`<包根>/mcp.json` 和 `<包根>/.mcp.json`，都是 JSON 对象，里面的 `mcpServers` 是「名称 → 条目」的对象。文件不是 JSON 对象、或 `mcpServers` 不是对象，就当作该文件没有配置。名称必须是非空字符串。
- 先读 `mcp.json` 再读 `.mcp.json`；两个文件里同名的，以 `mcp.json` 的条目为准（`mcp.json` 里该条目不合格也不回退到 `.mcp.json`）。
- 每个条目必须显式写 `type`（字符串）；缺 `type` 或 `type` 不认识 → 这一条跳过。两种 `type`：
  - `"local"`：`command` 必须是非空字符串数组（第一个是可执行文件，其余是参数），每项非空。可选字段：`cwd`（字符串）、`environment`（字符串到字符串的对象）、`timeout`、`disabled`、`codemode`（布尔）、`protocol`（照 `Mcp.ServerConfig`）。这些可选字段原样保留。
  - `"remote"`：`url` 必须是非空字符串且能按 http/https 解析。可选字段：`headers`（字符串到字符串的对象），以及同样原样保留的 `disabled`、`codemode`、`timeout`、`protocol`。
  - 字段类型不对（比如 `command` 不是数组、`environment` 不是字符串映射）也算坏条目，跳过。
- 包内路径规则：`cwd` 是相对路径时按包根解析成绝对路径，且解析结果必须在包根内（等于包根或在包根之下），否则这一条跳过；`cwd` 是绝对路径且不在包根内也跳过。`command` 各项里以 `./`、`../` 开头或以 `.`/`..` 组成的相对路径，也按包根解析成绝对路径，逃出包根就跳过整条；其余（`node` 这样的命令名、绝对路径、`-y` 这样的选项）原样保留。不做 `${...}` 之类的变量替换。
- 实现写法：新建 `packages/core/src/plugin/portable-mcp.ts`，自导出命名空间 `PluginPortableMcp`；导出异步函数 `servers(directory: string): Promise<Record<string, Mcp.ServerConfig>>`，用 `node:fs/promises` 读文件，任何读/解析失败当作没有，永不抛错。配置对象是普通 JSON 对象即可，`host.mcp` 的 `set` 会按 schema 解码。
- 接入位置：`packages/core/src/plugin/module.ts` 的可移植分支（#58 已在这里加了技能）。`load` 里读 `PluginPortableMcp.servers(operation.target)`，用已有的 `watch(...)` 监听 `mcp.json` 和 `.mcp.json` 两个文件，`revision` 的 JSON 数组里加入协议服务配置，`effect` 里用 `host.mcp.transform((editor) => { for (const [name, config] of Object.entries(servers)) editor.set(name, config) })` 登记，和已有的技能登记放在同一个 `effect` 里（两者都没有时保留 `Effect.void`）。插件的 scope 关闭时登记会自动移除，不要另写清理。
- 现有可参考：`packages/core/src/plugin/portable.ts` 的 `skills`（同样结构的读取函数）、`packages/core/test/plugin/portable.test.ts`、`module.test.ts` 里 `portable plugin:` 的用例、`packages/core/test/mcp/harness.ts` 的 `world()`、`packages/core/test/mcp/config.test.ts`、`packages/core/test/fixture/mcp.ts`（注意 `PluginTestLayer` 把 `Mcp.node` 换成了空实现，要验证真实连接需用真实 `Mcp` 服务的层或 mcp harness）。

## 路径

| 动作 | 路径（相对工作目录） |
|------|------|
| 新建 | `packages/core/src/plugin/portable-mcp.ts` |
| 修改 | `packages/core/src/plugin/module.ts`（只改可移植分支和必要 import） |
| 新建 | `packages/core/test/plugin/portable-mcp.test.ts`（`servers` 的单元用例：两个文件合并与优先级、本地/远程合格、缺 type、字段类型不对、路径逃出包根、文件坏掉、目录不存在） |
| 修改 | `packages/core/test/plugin/module.test.ts`（加两条集成用例，见步骤） |

## 步骤

1. 实现 `PluginPortableMcp.servers`。
2. 在 `module.ts` 可移植分支接入 `host.mcp.transform`、监听两个配置文件、更新 `revision`。
3. 写测试，`it`/`describe` 名字必须包含下面的片段（检查脚本按名字过滤）；用真实实现，不 mock：
   - `portable mcp: connects servers`：一个带 `.blackbean-plugin` 清单的包，`mcp.json` 里放一个本地服务（用 `node:fs` 写一个包内的 stdio MCP 脚本，或复用 `packages/core/test/mcp/fixture/stdio.ts`，通过条目里的 `environment` 传它的 `MCP_FIXTURE`；命令用 `[process.execPath, "./<脚本相对路径>"]`）和一个远程服务（用 `packages/core/test/mcp/fixture/http.ts` 的 `serve({ era: "modern" })` 起临时服务，`url` 填它的地址）。用真实 `Mcp.Service`（不要被 `PluginTestLayer` 换成空实现）加载并激活这个可移植插件后，`mcp.servers()` 里有这两个名称，且两者状态都到达 `connected`。再测同名时 `mcp.json` 的条目胜出（比如 `.mcp.json` 里同名指向另一个 url/命令，最终连接的是 `mcp.json` 的），以及卸载插件（移除 add 操作）后这两个服务从列表消失。
   - `portable mcp: skips bad entries`：同一个包里放：缺 `type` 的本地条目、`type` 未知的条目、`command` 不是数组的条目、`cwd` 为 `../outside` 逃出包根的条目、`command` 里 `./../../outside.js` 逃出包根的条目，外加一个合格的本地条目；激活后只有合格的那条出现在 `mcp.servers()` 里且能连上，坏条目都不出现、不让插件加载失败。
4. 在 `packages/core` 目录依次运行：`bun test test/plugin/portable-mcp.test.ts test/plugin/module.test.ts`、`bun test test/mcp/config.test.ts`、`bun typecheck`。有失败就修，不要删用例。

## 限制

- 不加新依赖；不改 `schema`、`plugin`、`server` 等别的包；不改 `supervisor.ts`、`source.ts`、`portable.ts`、`skill-file.ts`；不改 `extend.md`；不动 `.stride/` 里的文件。
- 不要改技能、钩子相关代码（别的任务在做）；`module.ts` 里只加本任务需要的行，不要重排或重写已有代码。
- 不处理 `disabled` 语义（原样保留字段，由现有 MCP 配置逻辑处理）。
- 遇到需要改 `schema` 才能解决的问题：停下报告，不要自己加字段。

## 验证

在 `D:\ProductDev\opencode-custom\.worktrees\task-59` 下，先设好 PATH（见上），再运行：

```
python C:\Users\Administrator\.blackbean\stride-bundle\1.2.30\skills\stride-toolbox\scripts\run_checks.py .stride/59
```

没有被任何检查覆盖的标准留给主对话，不要自己勾。

## 收尾

- 全部检查通过后，用中文汇报即可。不要碰任务台、不提交、不合并。
- 同一问题改两轮还不过：不要继续，汇报做了什么、哪个检查失败、卡在哪个未决问题，交回主对话。
