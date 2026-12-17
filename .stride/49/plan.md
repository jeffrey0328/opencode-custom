# 中继扫码逐次授权（#49）交接单

## 用户口径
- 取消「每次安装默认授权」（开放自助注册/auto-enroll）。
- 每次扫码后由电脑端逐次弹窗确认：同意才配对成功；拒绝/超时失败，手机有可操作提示。
- 开放注册保持关闭。

## 现状线索
- 2.7.0 auto-enroll：c16889e4；/hub/enroll 生产关闭时 403。
- 二维码链路：设置弹窗 invite → gui-plugins/pairing/phone-relay.ts → WS pair 帧 → relay/hub.ts(~242) db.invite → 手机 redeem。
- 文件：services/relay/{hub,device,store}.ts；gui-plugins/src/pairing/*；设置扫码弹窗。

## 设计要点
- 中继 pair/redeem 增「待批准」挂起态，桌面 WS 批准/拒绝；批准窗口有界（状态机）。
- 桌面确认弹窗：判别联合＋纯 transition＋driver；同意/拒绝/超时/断开全路径。
- 手机等待态＋失败可操作提示，不无限转圈。
- 移除安装/启动 auto-enroll。

## 检查
- relay 集成/单测：同意/拒绝/超时/过期；gui-plugins 单测；桌面 machine 单测（修复前失败）。
- 所改包 typecheck＋lint:changed main。
- 录屏挂任务台。

## 生产
- 不部署/不重启/不改 env；所需生产改动列报告交主会话批准（开放注册保持关闭）。

## 执行
- 子代理 ses_d7e8aba5effe...（#49 会话），worktree .worktrees/task-49，分支 opencode/task-49-scan-approve-9520。