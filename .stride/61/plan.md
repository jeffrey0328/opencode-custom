# 交接单 #61 关掉可移植包后技能、协议服务、钩子一起停

## 执行者规则

- 只按本交接单的步骤做，只改「路径」里列出的文件。
- 遇到本单没定的选择（路径、命名、行为取舍）：停下并报告，不要自己决定，不要绕过。
- 不要改 `checks.json`。检查不过就改实现；检查本身有错就如实报告。
- 不提交、不推送、不升版本号、不写 `DEVLOG.md`（这些由主对话做）。
- 你的工作目录是 `D:\ProductDev\opencode-custom\.worktrees\task-61`（分支 `opencode/task-61-portable-disable-d4f2`）。所有文件操作用这个目录下的绝对路径；shell 命令必须把 workdir 设成这个目录里的相应位置。不要碰 `D:\ProductDev\opencode-custom` 主检出，也不要切分支。
- 本机的 bun 不在 PATH 里，每条要跑 bun 或检查脚本的命令前先执行：`$env:PATH="D:\BleackBean-Env\bun\node_modules\bun\bin;$env:PATH"`。依赖已在这个工作目录装好。
- 完成后用简短中文汇报：做了什么、验证命令的输出、没做的事。

## 目标

#57 到 #60 已让只有清单的可移植包被列出、带出技能、连上协议服务、运行钩子。本任务确认并保证：在配置里用 `"-名称"` 关掉某个可移植包后，它带来的技能从列表消失、协议服务断开、钩子不再跑，旁边的插件不受影响；去掉 `"-名称"` 再打开后，这三块都恢复。

## 依据（已定，不得更改）

- 关掉的方式就是现有的 `-名称`（`packages/core/src/plugin/supervisor.ts` 的 `resolve` 把 `remove` 操作的目标和已加载可移植插件的 `id` 匹配；可移植插件的 `id` 就是清单上的名称）。
- 可移植包的三块东西都登记在插件自己的生效范围（scope）里：技能用 `host.skill.transform`、协议服务用 `host.mcp.transform`、钩子用 `host.session.hook` / `host.tool.hook` / `host.event.subscribe` 加 `Effect.forkScoped`。按设计，插件被移除、它的 scope 关闭时，这些登记应当自动撤销。本任务先写测试去验证这一点；如果测出哪一块没有随关掉撤销或没有随再打开恢复，就在实现里修（只做最小修复），不要改成在别处手动清理状态。
- 测试用真实实现，不 mock，写临时包（清单 `.blackbean-plugin/plugin.json`）：包内放一个合格的 `skills/<名字>/SKILL.md`，`mcp.json` 放一个能连上的本地 stdio 服务（照 `packages/core/test/plugin/module.test.ts` 里 `portable mcp:` 用例的写法，用 `itMcp` 那套真实 `Mcp` 服务和包内脚本），`hooks/hooks.json` 放一条把事件追加写到包根日志文件的命令（照 `module.test.ts` 里 `portable hooks:` 用例的写法，用 `process.execPath` 和相对脚本路径）。旁边再放一个代码插件（`index.ts` + 清单里不写可移植清单，照 `supervisor.test.ts` 里 `portable plugin: can be disabled by name` 的写法），确认它始终在。

## 路径

| 动作 | 路径（相对工作目录） |
|------|------|
| 新建 | `packages/core/test/plugin/portable-disable.test.ts` |
| 修改 | `packages/core/test/plugin/module.test.ts`（如果集成用例更适合放这里，可加在这里并在 portable-disable.test.ts 保留共享辅助；二选一即可） |
| 修改 | 仅在测试证明确有缺陷时改实现：`packages/core/src/plugin/module.ts`、`packages/core/src/plugin/portable-hooks.ts`、`packages/core/src/plugin/portable-mcp.ts`、`packages/core/src/plugin/supervisor.ts` 或 `packages/core/src/plugin.ts`（最小改动，不重构） |

## 步骤

1. 写集成用例，`it`/`describe` 名字必须包含下面的片段（检查脚本按名字过滤）：
   - `portable plugin: disable stops skills, mcp and hooks`：用真实服务层（含真实 `Mcp`、`Skill`、`PluginHooks`、`Plugin`）加载并激活可移植包和旁边的代码插件。先确认三块都在：技能列表里有它、`mcp.servers()` 里它的服务到 `connected`、触发一次钩子（例如 `hooks.trigger("session", "experimental.idle", { sessionID, background: [] })` 或 `hooks.trigger("tool", "execute.before", ...)`）后包根日志文件里有记录。然后通过和 `supervisor` 相同的 `-名称` 路径关掉它（用 `SdkPlugins` 的 `source.operations` 加 `{ type: "remove", target: "<清单名称>" }` 并触发一次重算，照 `supervisor.test.ts` 的 `portable plugin: can be disabled by name`；如果该测试的夹具拿不到真实 `Mcp`，也可以直接通过 `Plugin.Service` 激活不含它的列表来验证同一 scope 关闭结果，但要说明）。关掉后：技能列表里没有它（它的技能 id 查不到），`mcp.servers()` 里没有它的服务（等到底），再触发同样的钩子后日志文件没有新增行；旁边的代码插件仍在插件列表里。
   - `portable plugin: enable restores skills, mcp and hooks`：接着去掉 `remove` 操作再重算，确认技能回到列表、协议服务回到 `mcp.servers()` 并到 `connected`、触发钩子后日志文件又有新行；旁边的代码插件始终在。
2. 如果用例失败，判断是哪一块没有随 scope 关闭撤销（或没有随再打开重新登记），做最小修复后再跑，不要删用例或放宽断言。
3. 在 `packages/core` 目录依次运行：`bun test test/plugin/portable-disable.test.ts test/plugin/module.test.ts test/plugin/supervisor.test.ts test/plugin/portable.test.ts`、`bun typecheck`。有失败就修，不要删用例。

## 限制

- 不加新依赖；不改 `schema`、`server` 等别的包；不改协议；不改 `extend.md`；不动 `.stride/` 里的文件。
- 不要改 #57-#60 的既有行为；不处理禁用后重新加载文件变化等别的需求。
- 遇到需要改 `schema` 或协议才能解决的问题：停下报告，不要自己改。

## 验证

在 `D:\ProductDev\opencode-custom\.worktrees\task-61` 下，先设好 PATH（见上），再运行：

```
python C:\Users\Administrator\.blackbean\stride-bundle\1.2.30\skills\stride-toolbox\scripts\run_checks.py .stride/61
```

没有被任何检查覆盖的标准留给主对话，不要自己勾。

## 收尾

- 全部检查通过后，用中文汇报即可。不要碰任务台、不提交、不合并。
- 同一问题改两轮还不过：不要继续，汇报做了什么、哪个检查失败、卡在哪个未决问题，交回主对话。
