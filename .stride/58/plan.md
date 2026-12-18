# 交接单 #58 从可移植包加载技能

## 执行者规则

- 只按本交接单的步骤做，只改「路径」里列出的文件。
- 遇到本单没定的选择（路径、命名、行为取舍）：停下并报告，不要自己决定，不要绕过。
- 不要改 `checks.json`。检查不过就改实现；检查本身有错就如实报告。
- 不提交、不推送、不升版本号、不写 `DEVLOG.md`（这些由主对话做）。
- 你的工作目录是 `D:\ProductDev\opencode-custom\.worktrees\task-58`（分支 `opencode/task-58-portable-skills-d1e4`）。所有文件操作用这个目录下的绝对路径；shell 命令必须把 workdir 设成这个目录里的相应位置。不要碰 `D:\ProductDev\opencode-custom` 主检出，也不要切分支。
- 完成后用简短中文汇报：做了什么、验证命令的输出、没做的事。

## 目标

任务 #57 已让「没有代码入口、只有清单」的插件目录被列成一个可移植插件（`packages/core/src/plugin/portable.ts`、`module.ts` 的 `load`，生成物的 `effect` 目前什么都不做）。本任务让这样的包带出技能：包根下 `skills/` 的下一层，每个带 `SKILL.md` 的文件夹成为一条可用技能。

## 依据（已定，不得更改）

- 只看 `<包根>/skills/<文件夹>/SKILL.md` 这一层；更深层、不带 `SKILL.md` 的文件夹、说明书等多余文件都忽略；技能目录以点开头的忽略。
- 一条技能合格，必须同时满足：frontmatter 里有非空的 `name`；`name` 与文件夹名完全一致；有非空 `description`；frontmatter 能解析。不合格的这一条跳过，同一个包里其他技能照常登记；跳过不报错、不让包加载失败。
- 技能的 id、名称、描述、正文、路径、`autoinvoke`（含 `disable-model-invocation`、`metadata` 里的 `opencode/autoinvoke`）的解析，直接用现成的 `SkillFile.parse`（`packages/core/src/config/plugin/skill-file.ts`），不要另写一套。它对缺名称会回退到文件夹名，所以「缺名称」要你在调用它之前自己判断：先用 `ConfigMarkdown.parseOption(content)`（`packages/core/src/config/markdown.ts`）取 `data.name`，要求是非空字符串且等于文件夹名。
- 技能在这个插件的 `effect` 里用 `host.skill.transform((editor) => { for (const skill of skills) editor.add(skill) })` 登记（`host` 就是 `effect` 的参数；参照 `packages/core/src/config/plugin/skill.ts` 末尾的 `ctx.skill.transform`）。不要直接用 `Skill.Service`。
- 技能读取放在 `effect` 执行时读，不要在 `load` 里读；但 `load` 要监听 `skills` 目录（用已有的 `watch`，它能处理目录），并把「技能列表（id、描述、正文）」放进 `revision`，这样改技能文件会触发重新加载。为此 `load` 里也需要读一次技能，读取函数共用同一个。
- 同 id 的技能在包内只会因文件夹同名而重复，文件夹名唯一，所以不用处理包内重名。包技能与别处同 id 技能的冲突不在本任务范围，不处理。

## 路径

| 动作 | 路径（相对工作目录） |
|------|------|
| 修改 | `packages/core/src/plugin/portable.ts`（新增导出异步函数 `skills(directory: string): Promise<Skill.Info[]>`：读 `<directory>/skills` 下一层，返回合格技能，按文件夹名排序；用 `node:fs/promises` 读；任何读取失败当作没有，永不抛错） |
| 修改 | `packages/core/src/plugin/module.ts`（`load` 的可移植分支：读 `PluginPortable.skills(operation.target)`；`watch(path.join(operation.target, "skills"))`；`revision` 改为 `JSON.stringify([operation, portable, skills])`；`effect` 改为 `(host) => host.skill.transform(...)`，没有技能时不登记；其余不变） |
| 修改 | `packages/core/test/plugin/module.test.ts`（加两条用例，见步骤） |
| 修改 | `packages/core/test/plugin/portable.test.ts`（加 `skills` 函数的单元用例，见步骤） |

## 步骤

1. 在 `portable.ts` 实现 `skills`。
2. 在 `module.ts` 接入。注意 `features` 仍是 `{}`（不加新特性字段，不改 schema）。
3. 写测试，`it`/`describe` 名字必须包含下面的片段（检查脚本按名字过滤）；用真实实现，不 mock，写法照同文件已有的用例（`portable plugin: recognizes manifests` 是最好的参照；`PluginTestLayer` 已带 `Skill.node`）：
   - `portable plugin: loads skills`：一个 `.blackbean-plugin` 清单的包，`skills/` 下放两个合格技能（其中一个用 `disable-model-invocation: true`）；经 `PluginModule.make().load` + `plugins.activate` 之后，`Skill.Service` 的 `list()` 里出现这两条，id、名称、描述正确、`autoinvoke` 与 frontmatter 一致，能用 `Skill.Service.get` 取到并且正文是文件里的正文。同一个包里放一个没有 `SKILL.md` 的文件夹和一个多余的 `README.md`，它们不产生技能。
   - `portable plugin: validates skills`：包里放四个不合格技能（缺 `name`、缺 `description`、`name` 与文件夹名不一致、frontmatter 不是合法 YAML）外加一个合格的；激活后只有合格的那条出现，包仍然作为插件列出且状态是 active。再在 `portable.test.ts` 里对 `skills(directory)` 直接测同样的场景，并测 `skills` 目录不存在时返回空数组。
4. 在 `packages/core` 目录依次运行：`bun test test/plugin/portable.test.ts test/plugin/module.test.ts`、`bun typecheck`。有失败就修，不要删用例。

## 限制

- 不加新依赖；不改 `schema`、`plugin`、`server` 等别的包；不改 `supervisor.ts`、`source.ts`、`skill-file.ts`、`skill.ts`；不改 `extend.md`；不动 `.stride/` 里的文件。
- 不要让清单里的 `skills` 字段起作用，只认 `skills/` 目录约定。
- 不处理协议服务（`mcp.json`）和钩子（`hooks/`），那是后面任务的事。
- 遇到需要改 `schema` 或 `Skill` 内部结构才能解决的问题：停下报告，不要自己改。

## 验证

```
python C:\Users\Administrator\.blackbean\stride-bundle\1.2.30\skills\stride-toolbox\scripts\run_checks.py .stride/58
```

没有被任何检查覆盖的标准留给主对话，不要自己勾。

## 收尾

- 全部检查通过后，用中文汇报即可。不要碰任务台、不提交、不合并。
- 同一问题改两轮还不过：不要继续，汇报做了什么、哪个检查失败、卡在哪个未决问题，交回主对话。
