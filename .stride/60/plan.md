# 交接单 #60 从可移植包运行钩子

## 执行者规则

- 只按本交接单的步骤做，只改「路径」里列出的文件。
- 遇到本单没定的选择（路径、命名、行为取舍）：停下并报告，不要自己决定，不要绕过。
- 不要改 `checks.json`。检查不过就改实现；检查本身有错就如实报告。
- 不提交、不推送、不升版本号、不写 `DEVLOG.md`（这些由主对话做）。
- 你的工作目录是 `D:\ProductDev\opencode-custom\.worktrees\task-60`（分支 `opencode/task-60-portable-hooks-c9f1`）。所有文件操作用这个目录下的绝对路径；shell 命令必须把 workdir 设成这个目录里的相应位置。不要碰 `D:\ProductDev\opencode-custom` 主检出，也不要切分支。
- 本机的 bun 不在 PATH 里，每条要跑 bun 或检查脚本的命令前先执行：`$env:PATH="D:\BleackBean-Env\bun\node_modules\bun\bin;$env:PATH"`。依赖已在这个工作目录装好。
- 完成后用简短中文汇报：做了什么、验证命令的输出、没做的事。

## 目标

任务 #57、#58、#59 已让只有清单的可移植包被列出、带出技能和协议服务。本任务让包根 `hooks/hooks.json` 里的钩子在五个时机运行包内命令：SessionStart（新会话）、UserPromptSubmit（用户提交）、PreToolUse（工具调用前）、PostToolUse（工具调用后）、SessionEnd（会话结束）。用户提交和工具调用前的钩子可以拒绝这次操作；命令失败、超时、找不到程序都不影响会话继续。

## 依据（已定，不得更改）

- 文件：`<包根>/hooks/hooks.json`，格式与 Claude Code 一致：顶层 `hooks` 是对象，键是事件名，值是数组；数组每项是一个组 `{ "matcher"?: string, "hooks": [ { "type": "command", "command": ..., "timeout"?: number } ] }`。只认这五个事件名（大小写一致）：`SessionStart`、`UserPromptSubmit`、`PreToolUse`、`PostToolUse`、`SessionEnd`；其他事件名、坏的组、坏的条目都跳过，其他照常生效。文件读不了、不是对象就当作没有钩子，永不抛错。
- `command` 必填：可以为非空字符串数组（第一个是可执行文件，其余是参数），也可以为单个字符串（按空白拆成可执行文件和参数，支持用单引号或双引号包住含空格的参数，不展开变量、通配符，不经过任何 shell）。`type` 必须是 `"command"`。`timeout` 可选，单位秒，正数，默认 60 秒，到点杀掉继续。
- 命令的替换与路径：执行前把每个 token 里的 `${CLAUDE_PLUGIN_ROOT}` 替换成包根绝对路径；`./`、`../` 开头或等于 `.`、`..` 的 token 按包根解析成绝对路径，解析结果逃出包根就跳过这一条；其余 token（`node` 这样的命令名、绝对路径、`-x` 选项、普通参数）原样使用。工作目录是包根，环境变量继承当前进程并加上 `CLAUDE_PLUGIN_ROOT=<包根>`。
- `matcher`：PreToolUse 和 PostToolUse 用它对工具名做正则匹配（`new RegExp(matcher)`，工具名取自 `event.tool`）；不写或空字符串表示全部工具；正则不合法就跳过这一组。其他三个事件忽略 matcher。
- 启动进程：用 `node:child_process` 的 `spawn(executable, args, { cwd: packageRoot, shell: false, env, stdio: ["pipe", "pipe", "pipe"] })`，不经过 shell。stdin 写入一个 JSON 事件对象后关闭；收集 stdout/stderr（各自最多保留 1 MiB）；`timeout` 到了就 kill。必须用 `Effect.async` 或 `Effect.tryPromise` 包装成 Effect，取消时要杀掉子进程。
- 事件对象（写到 stdin 的 JSON），字段名照 Claude Code：
  - SessionStart：`{ hook_event_name: "SessionStart", session_id, cwd }`（`cwd` 是当前 `host.location.directory`）。
  - UserPromptSubmit：`{ hook_event_name: "UserPromptSubmit", session_id, cwd, prompt }`，`prompt` 是 `event.prompt.text`。
  - PreToolUse：`{ hook_event_name: "PreToolUse", session_id, cwd, tool_name: event.tool, tool_input: event.input }`。
  - PostToolUse：`{ hook_event_name: "PostToolUse", session_id, cwd, tool_name: event.tool, tool_input: event.input, tool_response }`，`tool_response` 在 `event.status === "completed"` 时是 `event.result`，否则是 `event.error`；序列化不了就省略该字段。
  - SessionEnd：`{ hook_event_name: "SessionEnd", session_id, cwd }`。
  - `session_id` 用字符串。事件对象用 `JSON.stringify` 写入，写入失败当作命令失败。
- 结果判定：退出码 0 → 放行。退出码 2 → 拒绝：拒绝原因取 stderr 去掉首尾空白；stderr 为空时取 stdout 去掉首尾空白；都为空时用 `"Blocked by hook"`。其他退出码、找不到可执行文件、启动出错、超时、写 stdin 出错 → 只记一条警告日志，按放行处理，绝不把会话或工具调用弄失败。
- 五个时机的接入（都在插件的 `effect: (host) => ...` 里，按当前插件的 scope 登记，禁用/卸载插件时一并移除，不要另写清理）：
  - SessionStart：`host.event.subscribe({ types: ["session.created"] })` 的流，对每个事件运行 SessionStart 钩子（用 `Effect.forkScoped` 跑流，钩子命令在流处理里等它跑完）。
  - UserPromptSubmit：`host.session.hook("prompt", (event) => ...)`，逐个运行匹配的钩子，遇到拒绝就失败，错误类型是下面新增的 `PromptRejectedError`。
  - PreToolUse：`host.tool.hook("execute.before", (event) => ...)`，遇到拒绝就 `Effect.fail(new Tool.Error({ message }))`（`Tool.Error` 来自 `@opencode/schema/tool`，用法照 `packages/plugin/src/effect/tool.ts` 的类型）。
  - PostToolUse：`host.tool.hook("execute.after", (event) => ...)`，不拒绝。
  - SessionEnd：`host.session.hook("experimental.idle", (event) => ...)`，不拒绝。
- 用户提交的正式拒绝通道（用户 2026-12-18 拍板）：
  - 新建 `packages/schema/src/prompt-rejected.ts`，导出 `PromptRejectedError`：`Schema.TaggedError<PromptRejectedError>()("PromptRejectedError", { message: Schema.String })`，自导出命名空间照同目录其他 schema 文件。
  - `packages/plugin/src/effect/session.ts`：新增导出接口 `SessionFailures`（`prompt` 为 `PromptRejectedError`，其余钩子为 `never`，写法照 `packages/plugin/src/effect/tool.ts` 的 `ToolFailures`），`SessionDomain` 的 `hook` 改为 `ModelHooks<SessionHooks, SessionFailures>`。
  - `packages/core/src/plugin/hooks.ts`：`Failures` 里 `session` 从 `NoFailures<SessionHooks>` 改为 `SessionFailures`，注释相应更新。
  - `packages/core/src/session/prompt.ts`：`hooks.trigger("session", "prompt", ...)` 失败时让该失败直接传出 `SessionPrompt.prepare`（不改名、不吞掉）。
  - `packages/core/src/session.ts`：在错误导出列表里导出 `PromptRejectedError`（从 `@opencode/schema/prompt-rejected` 再导出或加到 `session/error.ts` 后一并导出，任选其一，保持类型可用）。
  - `packages/server/src/handlers/session.ts` 的 `session.prompt` 处理里加 `Effect.catchTag("PromptRejectedError", (error) => Effect.fail(new InvalidRequestError({ message: error.message, kind: "prompt_rejected", field: "prompt" })))`。不改协议定义、不改 `packages/protocol`、不跑代码生成。
  - 如果 `bun typecheck` 显示别的内部调用方（如 codemode agents、plugin command 等）因这个新错误类型报错，在它们那里把该错误转成它们现有的错误类型或 `Effect.catchTag` 处理成合适的失败，保持行为是「提交被拒绝、不进入收件箱」；如果牵涉面超出你能在本任务内合理收住的范围，停下报告。
- 实现文件：新建 `packages/core/src/plugin/portable-hooks.ts`，自导出命名空间 `PluginPortableHooks`。导出异步函数 `config(directory: string): Promise<HookConfig>` 读取并校验配置（返回结构自己定，但要能 JSON 序列化放进 `revision`，且永不抛错），以及一个在插件 effect 里调用的函数，例如 `register(host, directory, config)`（`host` 类型用 `@opencode/plugin/effect/plugin` 的 `Context`），在里面登记上面五类钩子。
- 接入位置：`packages/core/src/plugin/module.ts` 的可移植分支（#58、#59 在这里改了；本任务只加本任务需要的行，不要重排或重写已有代码）。`load` 里读 `PluginPortableHooks.config(operation.target)`，用已有的 `watch(path.join(operation.target, "hooks", "hooks.json"))` 监听，`revision` 的 JSON 数组里加入钩子配置，`effect` 里在有钩子时调用 `PluginPortableHooks.register(host, operation.target, hooks)`；没有钩子时不登记。注意 #59 的协议服务分支在别的工作目录里做，本工作目录没有它，不要自己加 MCP 相关代码。

## 路径

| 动作 | 路径（相对工作目录） |
|------|------|
| 新建 | `packages/schema/src/prompt-rejected.ts` |
| 修改 | `packages/plugin/src/effect/session.ts` |
| 修改 | `packages/core/src/plugin/hooks.ts` |
| 修改 | `packages/core/src/session/prompt.ts`、`packages/core/src/session.ts`（及必要时 `packages/core/src/session/error.ts`） |
| 修改 | `packages/server/src/handlers/session.ts` |
| 新建 | `packages/core/src/plugin/portable-hooks.ts` |
| 修改 | `packages/core/src/plugin/module.ts`（只改可移植分支和必要 import） |
| 新建 | `packages/core/test/plugin/portable-hooks.test.ts` |
| 修改 | `packages/core/test/plugin/module.test.ts`（加两条集成用例，见步骤） |
| 修改 | 其他因新错误类型 typecheck 报错而必须调整的调用方（只做最小处理） |

## 步骤

1. 先加 `PromptRejectedError` 与钩子失败通道，跑 `packages/core` 的 `bun typecheck`，把受影响的调用方按上面规则处理到类型检查通过。
2. 实现 `portable-hooks.ts`（配置读取、命令解析与运行、五类钩子登记）。
3. 接入 `module.ts` 可移植分支。
4. 写测试，`it`/`describe` 名字必须包含下面的片段（检查脚本按名字过滤）；用真实实现，不 mock，命令脚本写成临时包里的真实 JS 文件（用 `process.execPath` 作可执行文件、`./hooks/xxx.mjs` 作相对脚本路径；脚本从 stdin 读 JSON，把每行事件和需要的信息追加写到包根下一个日志文件，按参数或事件内容决定退出码和 stderr）：
   - `portable hooks: run at five moments`：一个带 `.blackbean-plugin` 清单的包，`hooks/hooks.json` 给五个事件各配一条命令（PreToolUse/PostToolUse 可以带 `matcher` 限定一个工具名，并另配一条不匹配的确认它不跑）。激活插件后依次触发：用真实 `Session.Service` 新建一个会话（SessionStart），调用 `sessions.prompt` 提交一条提示词（UserPromptSubmit，提交成功），用 `PluginHooks.Service.trigger("tool", "execute.before", ...)` 和 `execute.after` 触发匹配的工具名（PreToolUse、PostToolUse），最后触发 `hooks.trigger("session", "experimental.idle", { sessionID, background: [] })`（SessionEnd）。等日志文件里出现五种 `hook_event_name` 各至少一条，且字段（session_id、prompt、tool_name 等）正确；不匹配的 matcher 那条没有出现在日志里。会话与钩子相关的测试夹具可参照 `packages/core/test/plugin/module.test.ts`、`packages/core/test/session-activation.test.ts`、`packages/core/test/plugin-failure.test.ts`。
   - `portable hooks: reject and isolate failures`：同一包或新包里配四类钩子：UserPromptSubmit 在提示词含 `BLOCK_PROMPT` 时退出码 2 并在 stderr 写 `prompt rejected by hook`；PreToolUse 在工具名为 `blocked_tool` 时退出码 2 并在 stderr 写 `tool rejected by hook`；SessionStart 的命令不存在（或脚本退出码 1）；PostToolUse 的命令退出码 1。验证：提交 `BLOCK_PROMPT` 时 `sessions.prompt` 失败且错误消息是 `prompt rejected by hook`，这条提示词没有进入会话（消息/收件箱里查不到）；提交普通提示词成功。触发 `blocked_tool` 的 `execute.before` 失败且 `Tool.Error` 的消息是 `tool rejected by hook`；触发普通工具名的 `execute.before` 成功。命令失败的那些时机（SessionStart、PostToolUse）不影响会话：之后仍能成功提交提示词并触发工具钩子。
5. 在 `packages/core` 目录依次运行：`bun test test/plugin/portable-hooks.test.ts test/plugin/module.test.ts test/plugin/portable.test.ts test/plugin/supervisor.test.ts test/session-activation.test.ts`、`bun typecheck`；在 `packages/server` 目录运行 `bun typecheck`；在 `packages/plugin` 目录运行 `bun typecheck`；在 `packages/schema` 目录运行 `bun typecheck`。有失败就修，不要删用例。

## 限制

- 不加新依赖（`node:child_process` 是内置模块）；不改 `schema` 里已有的类型字段；不改 `packages/protocol`、不跑代码生成；不改 `extend.md`；不动 `.stride/` 里的文件。
- 不要做协议服务（`mcp.json`）、技能、`disabled` 开关的联动（那是别的任务）；只做钩子本身。
- 不做钩子输出改写工具输入/结果（`hookSpecificOutput` 之类），只做放行和拒绝。
- 遇到需要改协议或签名才能解决的问题：停下报告，不要自己扩大改动。

## 验证

在 `D:\ProductDev\opencode-custom\.worktrees\task-60` 下，先设好 PATH（见上），再运行：

```
python C:\Users\Administrator\.blackbean\stride-bundle\1.2.30\skills\stride-toolbox\scripts\run_checks.py .stride/60
```

没有被任何检查覆盖的标准留给主对话，不要自己勾。

## 收尾

- 全部检查通过后，用中文汇报即可。不要碰任务台、不提交、不合并。
- 同一问题改两轮还不过：不要继续，汇报做了什么、哪个检查失败、卡在哪个未决问题，交回主对话。
