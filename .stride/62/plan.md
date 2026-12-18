# 交接单 #62 内置说明写清可移植包怎么用

## 执行者规则

- 只按本交接单的步骤做，只改「路径」里列出的文件。
- 遇到本单没定的选择（路径、命名、行为取舍）：停下并报告，不要自己决定，不要绕过。
- 不要改 `checks.json`。检查不过就改实现；检查本身有错就如实报告。
- 不提交、不推送、不升版本号、不写 `DEVLOG.md`（这些由主对话做）。
- 你的工作目录是 `D:\ProductDev\opencode-custom\.worktrees\task-62`（分支 `opencode/task-62-portable-docs-e5a3`）。所有文件操作用这个目录下的绝对路径；shell 命令必须把 workdir 设成这个目录里的相应位置。不要碰 `D:\ProductDev\opencode-custom` 主检出，也不要切分支。
- 本机的 bun 不在 PATH 里，每条要跑 bun 或检查脚本的命令前先执行：`$env:PATH="D:\BleackBean-Env\bun\node_modules\bun\bin;$env:PATH"`。依赖已在这个工作目录装好。
- 完成后用简短中文汇报：做了什么、验证命令的输出、没做的事。

## 目标

应用自带的扩展说明（内置技能 `extend` 的正文）现在只讲了代码插件。把可移植插件包写进这份说明：丢进插件目录即生效；清单、技能、协议服务、钩子各放哪、什么格式；和代码插件的区别。读说明的人要能分清两种插件，并能按说明写出可被本应用装上的可移植包。

## 要写进说明的事实（已定，不得更改；以代码现状为准）

说明文件是 `packages/core/src/plugin/skill/extend.md`。在 `## Plugins` 一节里补：先在该节开头用英文讲清有两种插件——**code plugin**（代码插件，有代码入口：`package.json` 的 `exports` 或目录里的 `index`/`server`/`tui`/`rpc` 入口，用 `Plugin.define` 导出，下面现有内容讲的都是它）和**portable plugin**（可移植插件包，没有代码入口，只有文件和清单，丢进 `.blackbean/plugins/`、`~/.blackbean/plugins/` 或写进 `plugins` 就生效）。在 `### Server plugin` 之前新增一个英文标题 `### Portable plugin` 的小节，写下面全部内容：

- **认包（清单）**：目录下按优先级找第一个存在的位置：根目录 `plugin.json`（要求是 JSON 对象、`$schema` 是以 `https://agent-plugins.org/schemas/` 开头的字符串，并且 `name` 是非空字符串；没有这个 `$schema` 就当这个文件不存在，继续看后面的位置）；然后 `.blackbean-plugin/plugin.json`、`.codex-plugin/plugin.json`、`.claude-plugin/plugin.json`（这三种要求 `name` 和非空 `version` 都是非空字符串）。第一个存在的位置说了算，不合格就不当插件，不往后找。插件的 id 就是清单上的 `name`；配置里用 `"-名称"` 可以关掉它，关掉后它的技能、协议服务、钩子一起停，去掉再打开一起恢复。有代码入口的目录仍按代码插件装，清单被忽略。
- **技能**：`skills/<文件夹>/SKILL.md`，只看 `skills/` 下一层；frontmatter 要有 `name`（必须和文件夹名一致）和非空 `description`；不合格的跳过，同包其他技能照常生效；其他文件和更深的文件夹忽略。`SKILL.md` 的写法就是上面 `## Skill` 讲的格式。
- **协议服务（MCP）**：根 `mcp.json` 和 `.mcp.json` 都读，格式是 `{ "mcpServers": { "名称": 条目 } }`，同名以 `mcp.json` 为准。每个条目必须写 `type`：`"local"` 条目用 `command`（非空字符串数组：可执行文件加参数），可选 `cwd`、`environment`；`"remote"` 条目用 `url`（http/https 地址），可选 `headers`。字段不合格、缺 `type` 或相对路径（`cwd`、`command` 里以 `./` 或 `../` 开头的项）逃出包根，这一条跳过，其他照连。包内相对路径按包根解析。
- **钩子**：`hooks/hooks.json`，格式与 Claude Code 一致：`{ "hooks": { "<事件名>": [ { "matcher": "工具名正则（只用于 PreToolUse/PostToolUse，可省略）", "hooks": [ { "type": "command", "command": ..., "timeout": 60 } ] } ] } }`。只认五个事件名：`SessionStart`（新会话）、`UserPromptSubmit`（用户提交）、`PreToolUse`（工具调用前）、`PostToolUse`（工具调用后）、`SessionEnd`（会话结束）。`command` 可以是非空字符串数组（可执行文件加参数），也可以是字符串（按空白拆成可执行文件和参数，引号包住的参数保留空格；不经过 shell，不做变量展开）；`${CLAUDE_PLUGIN_ROOT}` 替换为包根；相对路径按包根解析，逃出包根的这一条跳过；`timeout` 单位秒，默认 60。事件内容以 JSON 写到命令的标准输入，带 `hook_event_name` 和 `session_id`，以及各自相关字段（`prompt`、`tool_name`、`tool_input`、`tool_response`）。退出码 0 放行；退出码 2 拒绝（`UserPromptSubmit` 和 `PreToolUse` 会挡住这次提交或工具调用），拒绝原因是标准错误去空白（没有就用标准输出，再没有用 `Blocked by hook`）；其他退出码、启动失败、超时只记警告，会话和工具调用照常继续。
- 给一个完整的极简例子，放在 `.blackbean/plugins/acme-pack/` 下：`.blackbean-plugin/plugin.json`（`{ "name": "acme-pack", "version": "1.0.0" }`）、`skills/acme-review/SKILL.md`（frontmatter `name: acme-review` 和 `description`）、`hooks/hooks.json`（一条 `PreToolUse` 示例）、`mcp.json`（一个 `"type": "local"` 的 `command` 数组示例和说明）。例子要符合上面的规则和现有 `## Skill`、`## MCP server` 的写法，能照抄就能被装上。

写法要求：英文（与 `extend.md` 其余正文一致，除非原文该节是中文）；简洁、直接、给最小可用写法；不复制大段配置参考表；不新增外部链接（要链接只用 `extend.md` 里已有且指向本说明内其他小节的写法，或 docs 页面里已有、肯定存在的链接——最稳妥是不加链接）。改之前先按仓库规则加载 `jeffrey-agent-check-skill` 技能并遵守它的写作规范（只写这一个文件；它的配套文件要求不适用于内置技能）。不要改说明里与可移植包无关的段落。

## 路径

| 动作 | 路径（相对工作目录） |
|------|------|
| 修改 | `packages/core/src/plugin/skill/extend.md` |

## 步骤

1. 读 `packages/core/src/plugin/skill/extend.md` 的 `## Pick the way`、`## Where files go`、`## Skill`、`## MCP server`、`## Plugins` 几节，保持同样风格。
2. 按上面的「要写进说明的事实」修改 `extend.md`。
3. 在 `packages/core` 目录运行 `bun test test/plugin/skill.test.ts`；在 `packages/plugin` 目录运行 `bun test test/gui-skill-modules.test.ts`。都通过。
4. 对照「要写进说明的事实」逐条检查说明里是否都写了、有没有和实现矛盾的地方（可对照 `packages/core/src/plugin/portable.ts`、`portable-mcp.ts`、`portable-hooks.ts`、`module.ts`）。

## 限制

- 只改 `packages/core/src/plugin/skill/extend.md`；不改代码、测试、schema、协议；不改 `.stride/` 里的文件；不提升版本号、不提交、不推送。
- 不加新依赖。

## 验证

在 `D:\ProductDev\opencode-custom\.worktrees\task-62` 下，先设好 PATH（见上），再运行：

```
python C:\Users\Administrator\.blackbean\stride-bundle\1.2.30\skills\stride-toolbox\scripts\run_checks.py .stride/62
```

没有被任何检查覆盖的标准留给主对话，不要自己勾。

## 收尾

- 全部检查通过后，用中文汇报即可。不要碰任务台、不提交、不合并。
- 同一问题改两轮还不过：不要继续，汇报做了什么、哪个检查失败、卡在哪个未决问题，交回主对话。
