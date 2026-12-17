# 弹出菜单/浮层关闭朝触发方向滑出（#53）交接单

## 用户口径
- #50 计划 B 的后半段：所有弹出菜单/浮层（Menu、Menu.Context、Menu.Sub、Popover、Select）关闭时朝触发方向滑出＋淡出，不是瞬间消失；减少动效下不渲染退出层。
- 硬约束（#50 实证）：不得为退出动画保持 Kobalte 交互内容挂载——保持挂载会回归两个已上线交互（保持挂载的菜单吞掉锚点右键；aria-hidden/焦点域取消从菜单项发起的重命名）。

## 方案
- 真实内容即时卸载。共享退出原语在 `packages/ui/src/overlays/flyout.ts`：
  - `trackFlyout(element)`：内容打开期间缓存它的克隆与位置（MutationObserver 看内容子树＋popper positioner 的 style＋animationend；`isConnected` 守卫防止卸载期的零矩形覆盖快照；ref 早于入文档，positioner 在首次 sync 时惰性挂上）。
  - `flyoutExit(target)`：在内容的 `onCloseAutoFocus`（Kobalte 内容卸载后触发）渲染独立退出层——克隆外形/位置/尺寸，`pointer-events:none`、`inert`、`aria-hidden`、标 `data-floating-overlay`（app/AGENTS.md），沿 `--flyout-shift` 朝锚点滑出＋淡出（`flyout-slide-out`，160ms，与飞入同节奏），动画结束卸载；无侧标或减少动效时不渲染，关闭保持即时。
- 接线五处：Menu.Content、Menu.Context.Content、Menu.Sub.Content（保留 Kobalte 子菜单 close 的 preventDefault）、Popover、Select。共享原语，不逐菜单硬写。

## 检查
- tabs.spec keeper 扩展：菜单滑入→滑出（退出层动画/方向/位置与菜单一致）、reduce 无退出层；bulk-close keeper：关闭后退出层存在且锚点右键立即生效；tab rename keeper：菜单项重命名不被退出层取消。bean-preferences keeper：select 关闭即时卸载＋退出层，关闭内容自身不再播动画。以上断言在修复前失败（已验证）。
- built 模式 tabs.spec 全文件＋rename 相关 spec（terminal/session-header/home）＋bean-preferences；ui/app typecheck；lint:changed main。
- 录屏：菜单开→关滑出（e2e 视频），挂 `.stride/53/`。

## 执行
- 子代理，worktree `.worktrees/task-53`，分支 `opencode/task-53-flyout-exit-9520`。仅该分支提交（conventional 带 (#53)），不合并/不 push/不发布；版本号随后续一起发版时统一处理。