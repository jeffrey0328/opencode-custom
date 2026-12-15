# 交接单：内置“等另一个对话做完叫醒我”

## 目标
一个对话（watcher）盯另一个对话（watched）；watched 一次运行结束（成功 / 失败 / 用户打断）时，服务器给 watcher 投一条带结果的 synthetic 通知并唤醒它。一次性、重启后仍有效。实验区 HTTP 接口 + SDK + 内置工具，功能开关 `session_watch`（onEverywhere）。

## 实现位置
- 契约：`packages/schema/src/session-watch.ts`（`SessionWatch.Watch { watcher, watched, armed }`）。
- 核心：`packages/core/src/session/watch.ts`（`SessionWatch.make({ kv, store, inbox, wake, suspended })`：`arm / cancel / list / settle / recover`）。
  - 记录存 KV：`session-watch:<watched>:<watcher>`。
  - 通知 ID 确定性：`msg_watch_<watched>_<idleMillis>`；先删记录再投递，崩溃后由 `recover` 用同一 ID 重放（inbox 幂等）。
  - 通知文本：`BackgroundResult.render('kind="session-watch" sessionID="…" state="completed|error|cancelled"', body)`，`description` 为短标签，`metadata.source = "session.watch"`。
- 触发点：
  - `packages/core/src/session/execution.ts` settled 钩子：`publishTerminal` 之后 `watch.settle(sessionID, outcome)`（shutdown 打断不触发）。
  - `packages/core/src/session/execution/restart.ts`：`prepareResume` 重试耗尽发布 `Execution.Failed` 后 `watch.settle(... failed)`；`resumeSuspendedSessions` 开头 `watch.recover()`（跳过 suspended、跳过 armed 晚于最后 idle 的）。
- 门面：`packages/core/src/session/session.ts` handle `watch / unwatch / watched`（`WatchSelfError` 在 `session/error.ts`）；`packages/core/src/session.ts` facade `watch / unwatch / watches`。
- 工具：`packages/core/src/tool/plugin/session-watch.ts`，名 `opencode.session.watch`，`codemode: true`，开关 `flags.current().session_watch.enabled`；注册在 `plugin/internal.ts`。
- 插件 SDK：`plugin/src/promise/session.ts`、`plugin/src/effect/session.ts` Pick 加 `watch/unwatch/watches`；`plugin/src/promise/adapter.ts` 与 `core/src/plugin/host.ts` 映射。
- 协议：`packages/protocol/src/groups/session.ts`：
  - `POST /api/experimental/session/:sessionID/watch` body `{ watched }` → `experimental.session.watch`
  - `DELETE /api/experimental/session/:sessionID/watch?watched=` → `experimental.session.unwatch`
  - `GET /api/experimental/session/:sessionID/watches` → `experimental.session.watches`
  - 服务器处理：`packages/server/src/handlers/session.ts`。`bun run generate`（packages/client）已跑。
- 开关：`packages/schema/src/config/flag.ts` registry `session_watch`，加入 `onEverywhere`。
- Lab：`packages/session-ui/src/timeline/timeline-row.lab.tsx` notices 场景加一条 session.watch 通知。

## 验证
- `packages/core`：`bun run script/test.ts test/session-watch.test.ts test/subagent-report.test.ts test/session-execution.test.ts test/session-owned.test.ts test/flag.test.ts`（113 pass）。
- `packages/server`：`bun test test/session-watch.test.ts`（1 pass）。`test/flag.test.ts` 在本改动前就失败（`draft_side_region` 进了 ui 列表但期望未更新），与本任务无关。
- `packages/protocol`：`bun test`（17 pass，含 experimental-identifiers）。`packages/plugin`：`bun test`（39 pass）。
- 类型检查：core / schema / protocol / server / plugin / client 均通过；`bun run check` 仅 `packages/app/src/session/timeline/message-timeline.tsx` 报错，该文件是 #35 对话正在改的，非本任务改动。
- oxlint 对本任务改动的文件无输出。
- 录屏：`watch-notice-mobile.webm` / `watch-notice-mobile.png`（Lab notices 场景，390px）。

## 已知边界
- 服务器 shutdown 打断不触发（会话未真正 idle）；重启后由 recover / settle 补。
- `recover` 只在 `resumeSuspendedSessions` 里跑；若 watched 在服务器关闭前已 idle 且 armed 早于该 idle，启动时补发。
- 反馈后要重新 arm（工具描述已写明）。工作流程 skill 待补规则（需先跑 agent-check）。
