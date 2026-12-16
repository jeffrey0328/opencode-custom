# 黑豆 2.7.0 交接文档（跨机续作）

读本文件前先看 `DEVLOG-270.md`（八路改动、证据、决策）与 `wrap-up-regression-log.md`（回归矩阵、测试侧修改、未跑清单、三条设备切换失败归因）。本文件只写「换一台电脑后如何接上」。

## 0. 起点
- 仓库 main 已含本批提交（版本 2.7.0 lockstep）。新机 clone 后 `bun install`。
- 不随仓库走的机器本地项：ssh 私钥（旧机 `~/.ssh/opencode_update`，更新站/中继同主机 `ubuntu@150.158.31.13`，见 gitignored 的 `packages/desktop/script/local.md`）；本机配对 `~/.local/share/opencode-phone/device.key`（2.7.0 发布后新机开远程即自动注册，无需迁移）；免安装试用目录 `.stride/35/preview-*`（gitignored，需重打）；旧机 temp 下的演练/验收脚本（不随 repo，按第 5 步思路重写）。
- 共享模拟服务：旧机 48635（bean35-dual）/48636（第二地址）不随 repo；新机用 `.stride/35/trial-scenes/provider.py` 起 48635，第二地址实例参照其 MODELS/KEYS 改端口与回复标识重起。

## 1. 收尾回归（先做）
1. 修 `packages/app/e2e/regression/desktop-devices.spec.ts` 三条基线即陈旧断言（:8 本机项可访问名含副标题→放宽匹配；:63 变体断言改 i18n 标签 High/Low；:188 按 deck 顺序「问题卡在前、权限卡在后」重排断连/重连流程）。归因细节见 wrap-up log。
2. 跑未跑清单：settings.spec.ts 提供商四条；timeline-stream「无计算泄漏」看门（若红先归因：回调路已二分证明与回调无关，疑似基线/环境，不得为绿删契约）；packages/server 的 model/credential-edit/model-list/integration-policy（--timeout 30000）；packages/core 的 form/tool-todo/tool-question；packages/gui-plugins 全单测；packages/app component-tests 的 plugin-* 与 question（冷扫描）。
3. 根 `bun run check`＋`bun run lint:changed HEAD` 零诊断。

## 2. 中继部署（需用户批准重启）
- 构建 services/relay 二进制→scp 到 `/opt/oc-relay/hub`→`systemctl restart oc-relay`。重启会断在线配对数秒，先向用户申请批准。
- 权限以**现 service 配置**为准：`deploy/oc-relay.service` 用 `DynamicUser=yes`＋`StateDirectory=oc-relay`，systemd 要求 `/var/lib/private` 为 **0700**；若为 0711 会报 "too permissive … refusing" 起不来（2026-12-16 实测）。旧交接「保留 0711＋oc-relay 属主」只适用于旧版非 DynamicUser 配置，现已不适用；部署后确认 `systemctl is-active oc-relay` 与 4088/4091 在听。
- 新端点 POST /hub/enroll 默认开；`RELAY_OPEN_ENROLL=0` 可回退手动签发；限流/上限/配额 env 见 DEVLOG。治理：`hub devices` / `hub revoke <id>`（以 oc-relay 用户、RELAY_DB=/var/lib/private/oc-relay/relay.sqlite 运行）。

## 3. 重打免安装试用包
- 新槽：`$env:BEAN35_BUILD_SLOT='preview-270-<n>'`；`bun .stride/35/build-preview.ts`。electron 下载若超时：用 `%LOCALAPPDATA%\electron\Cache` 内与 `packages/desktop/node_modules/electron/checksums.json` 校验一致的 zip，经临时脚本给 electron-builder 传 `-c.electronDist=<zip>`（旧机做法，脚本不随 repo，按需重建）。
- 复制 `.stride/35/trial-scenes/` 七件＋统计拓展的 package.json 与 dist/gui-experimental.cjs 到槽内；启动 `launch.py`；验收清单：专属后台身份、四条顶层会话、待处理请求、五项未提交改动、空测试凭据、统计插件 bundle 一致（参照 `.stride/35/preview.py` 的 check_service/request 与旧验收脚本思路重写）。
- 补拍「关闭项目后菜单消失」镜头；审阅八路录像（清单见 DEVLOG）。

## 4. 发布（需用户指令）
- `packages/desktop` 下 `bun run ship --notes-file ../../.stride/35/release-notes-270.md`（说明稿已随 repo）。版本 2.7.0 高于更新站 2.6.0；ship 自建同版 latest CLI、打包、隔离自检、发布更新站与 GitHub Release 并回读。
- 发布只使更新可用；安装由用户在已装应用点更新。

## 5. 提交/合并状态
本批已按用户指令「先推送合并」提交合并；收尾回归与部署/试用/发布在其后继续，续作产生的改动另走分支与合并请求。