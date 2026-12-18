# 交接单 #57 识别可移植插件包

## 执行者规则

- 只按本交接单的步骤做，只改「路径」里列出的文件。
- 遇到本单没定的选择（路径、命名、行为取舍）：停下并报告，不要自己决定，不要绕过。
- 不要改 `checks.json`。检查不过就改实现；检查本身有错就如实报告。
- 不提交、不推送、不升版本号、不改 `DEVLOG.md`（这些由主对话做）。
- 你的工作目录是 `E:\Git_Clone\opencode-custom\.worktrees\task-57`（分支 `opencode/task-57-plugin-manifest-c2d3`）。所有文件操作用这个目录下的绝对路径；shell 命令必须把 workdir 设成这个目录里的相应位置。不要碰 `E:\Git_Clone\opencode-custom` 主检出，也不要切分支。
- 完成后用简短中文汇报：做了什么、验证命令的输出、没做的事。

## 目标

插件目录（`.blackbean/plugins/`、`~/.blackbean/plugins/` 等已有的自动发现目录）里，一个没有代码入口、但带主流插件清单的文件夹，要被本应用列成一个插件，id 用清单上的名称；清单不合格的不当成插件，也不影响旁边的代码插件；配置里 `"-名称"` 能把它关掉。本任务只做「识别并列出」，包里的技能、协议服务、钩子由后面的任务接，这里的插件生成物里没有任何实际功能（`effect` 什么都不做）。

## 依据（已定，不得更改）

- 用户 2026-12-18 拍板：认四种清单，按下面的优先级取第一个找到的；「标准版本」对根清单就是它的 `$schema`，对另外三种就是清单里的 `version`。
- 四种清单与优先级（高到低）：
  1. 根目录 `plugin.json`：只有当它是 JSON 对象，且有字符串 `$schema` 以 `https://agent-plugins.org/schemas/` 开头时才算「存在」；不满足就当它不存在，继续看下一个位置。合格还需要非空字符串 `name`。
  2. `.blackbean-plugin/plugin.json`
  3. `.codex-plugin/plugin.json`
  4. `.claude-plugin/plugin.json`
  后三种的合格条件：JSON 对象，且 `name`、`version` 都是非空字符串。
- 「第一个存在的位置说了算」：它存在但不合格（不是 JSON、不是对象、缺名称或缺版本），就整体不当成插件，不再看后面的位置。
- 有代码入口（`Host.resolve` 能找到 server 或 gui）的目录仍按原方式装，清单被忽略；本任务只处理「没有代码入口」的目录。
- 已读过的现状：
  - `packages/core/src/config/plugin/source.ts` 的 `scan`：目录没有 server/gui 入口时 `return []`（第 172–173 行附近）；`-名称` 由 `packages/core/src/plugin/supervisor.ts` 的 `resolve` 按插件 id 匹配（对已装的包生效），不用改。
  - `packages/core/src/plugin/module.ts` 的 `load`：没有入口时抛 `LoadError("Plugin entrypoint not found: …")`；只有 GUI 部分的包已经能用 `effect: () => Effect.void` 的生成物列出，是同样的做法。
  - `Plugin.Features` 的字段全是可选，可以是 `{}`，不要改 schema，不要加 `portable` 之类新特性字段。

## 路径

| 动作 | 路径（相对工作目录） |
|------|------|
| 新建 | `packages/core/src/plugin/portable.ts`（自导出命名空间 `PluginPortable`，写法照 `source-directory.ts`；导出异步函数 `manifest(directory: string)`：返回合格清单 `{ name, version?, file, kind }`，否则 `undefined`；用 `node:fs/promises` 读文件；永不抛错） |
| 修改 | `packages/core/src/config/plugin/source.ts`（`scan` 改为导出，`location` 参数类型收窄为 `Pick<Location.Interface, "directory">`；没有代码入口的目录若有合格清单则保留这条 add 操作，`mtime` 取清单文件的修改时间，否则仍然丢弃） |
| 修改 | `packages/core/src/plugin/module.ts`（`load` 里，本地目录没有入口但有合格清单时，返回 `{ id: 清单名称, features: {}, revision: JSON.stringify([operation, 清单]), source: source(operation.target), effect: () => Effect.void }`，并 `watch` 清单文件；其余路径不变） |
| 新建 | `packages/core/test/plugin/portable.test.ts`（清单读取的单元测试） |
| 新建 | `packages/core/test/config/plugin-source.test.ts`（`scan` 的测试） |
| 修改 | `packages/core/test/plugin/module.test.ts`（加载与并存的用例）、`packages/core/test/plugin/supervisor.test.ts`（`-名称` 关闭的用例） |

## 步骤

1. 写 `portable.ts`，按「依据」里的规则实现 `manifest`。`kind` 取 `"standard" | "blackbean" | "codex" | "claude"`。
2. 改 `source.ts`：导出 `scan`，调整 `location` 类型；在 `scan` 里「没有入口」那一支，用 `Effect.promise(() => PluginPortable.manifest(operation.target))` 判断，合格就返回带 `mtime` 的 add 操作（`mtime` 用 `fs.stat` 清单文件，失败取 0，写法照同函数里已有的）。
3. 改 `module.ts` 的 `load`：见路径表。注意 `ManagedPolicy` 检查和 `blocked` 流程在 `load` 的外层，已经覆盖。
4. 写测试，`it`/`describe` 名字必须包含下面的片段（检查脚本按名字过滤）；用真实实现，不 mock，参照各文件已有的夹具和写法（`module.test.ts` 末尾的 GUI 包用例是最好的参照）：
   - `portable plugin: recognizes manifests`：四种位置各建一个文件夹，都被 `manifest` 识别且名称与清单一致；同时存在多个时按优先级取一个；`PluginModule.make().load` 返回的生成物 `id` 等于名称、`source` 为 `{ type: "local", path }`、`features` 为 `{}`，激活后出现在 `Plugin.Service` 的 `list()` 里。
   - `portable plugin: rejects invalid manifests`：根清单缺 `$schema`（回退到下一个位置，没有下一个就不是插件）；根清单有 `$schema` 缺 `name`；三种目录清单缺 `name` 或缺 `version`；清单不是合法 JSON；这些目录经 `scan` 都不产生 add 操作，`load` 报 `Plugin entrypoint not found`，同目录下另一个合格的包不受影响。
   - `portable plugin: coexists with code plugins`：同一个插件目录里一个有 `index.ts` 的代码插件和一个可移植包；`scan` 两条都出现；代码插件照常加载；一个同时有代码入口和清单的目录按代码插件加载。
   - `portable plugin: can be disabled by name`：在 `supervisor.test.ts` 里，操作序列 `[add 可移植包, remove "<名称>"]` 之后，该插件不在列表里；去掉 remove 后又在列表里；旁边的代码插件始终在。
5. 从 `packages/core` 目录依次运行：`bun test test/plugin/portable.test.ts test/config/plugin-source.test.ts test/plugin/module.test.ts test/plugin/supervisor.test.ts`、`bun typecheck`。有失败就修，不要删用例。

## 限制

- 不加新依赖；不改 `schema`、`plugin`、`server` 等别的包；不改 `supervisor.ts`；不改 `extend.md`（说明由后面的任务统一写）；不改 `.stride/` 里的文件。
- 不要让清单里的 `skills`、`mcpServers`、`hooks` 起任何作用，本任务只读 `name`、`version`、`$schema`。
- 遇到需要改 `schema` 才能解决的问题（比如列表里要标出「可移植包」）：停下报告，不要自己加字段。

## 验证

```
python C:\Users\duanjiahao\.stride\stride-plugin\skills\stride-toolbox\scripts\run_checks.py .stride/57
```

没有被任何检查覆盖的标准留给主对话，不要自己勾。

## 收尾

- 全部检查通过后，用中文汇报即可。不要碰任务台、不提交、不合并。
- 同一问题改两轮还不过：不要继续，汇报做了什么、哪个检查失败、卡在哪个未决问题，交回主对话。
