# 统一回归与陈旧断言收尾日志（未提交）

基线：c2ba6766（= HEAD，八路改动为未提交工作区）。模式：built（`VITE_OPENCODE_TEST_FIXTURES=1 bun run build`），独立 serve（`%TEMP%\opencode\e2e-serve-4317\serve.ts`，端口 4317），workers<=5，retries=0。

## 已验证通过

- 批 A 首跑：bean-providers、side-panels、session-timeline-tool-projection 全过；composer / new-session / session-request-docks 共 17 失败（归因见下）。总计 152 过 / 17 败。
- 修复后全量复跑（composer + new-session + session-request-docks，workers=5）：**125/125 通过**。
- 批 B part 1（tabs + desktop-devices，workers=5）：**96 过 / 3 败**（tabs 全过；desktop-devices 三条设备切换用例失败，归因见下）。
- 定向复跑：composer:1292 手机附件用例、composer:1849 思考强度用例、session-request-docks:271 自填答案居中用例 通过；composer:720 跨 Location 用例 `--repeat-each=3` 通过。

## 测试侧修改（未提交）

- `packages/app/e2e/regression/composer.spec.ts`
  - 模型按钮/变体菜单陈旧标签改为已发布 i18n 文案：`AlphaHighFree`、`BetaHighFree`（改为 `/Beta.*Free/` 模式，持有目录期间变体解析时机不确定）、`High`、`Medium`、`Default`（触发器与 menuitemradio）。
  - :1476 桌面模型对话框已无 "Manage models" 按钮（基线移除，仅手机抽屉保留）：替换对话框改走堆叠的 "Manage added providers"（`[data-slot="model-dialog-manage-connections"]`），按 push 语义重写尾部焦点断言。
  - :1291 重新开启自定义强度后产品恢复"上次使用的强度"（toggleThinking 优先 remembered last），断言改为 High 被按下。
- `packages/app/e2e/regression/new-session.spec.ts`
  - agent 标签 `Build`；项目菜单行 `menuitem`（原 `option`）。
  - :436 尾部改断言项目菜单打开；:539/:1459/:1647×2 入口改走草稿挂载时遮蔽的 `project.select` 命令（`ControlOrMeta+Shift+o`），位置对话框契约保留。
  - :874 采样前等待启动 splash  veil 卸载（`[data-component="web-splash"]` count 0）——负载下截图曾采到 splash 亮像素。
  - :976 textContent 空格修正 `Pending ModelHighFree`。
- `packages/app/e2e/regression/session-request-docks.spec.ts`
  - 状态组与项目section同列会话导致 strict mode 违规（侧边栏状态组为本次改动、有意行为，tabs keeper 已证明）：新增 `conversationRow` 把行限定到项目 section，与 desktop-devices 同模式。
- 产品侧最小修复（披露，未提交）：`packages/app/src/session/requests/session-question-dock-windows.css` 的 `windows-question-custom-toggle` `min-block-size` 42px→36px。压缩卡片一路把字段压到 36px 行设计（图标 margin 10px、注释 "36px row"），但 toggle 最小高度遗留 42px，使行保持旧高且字段不再居中；keeper :271 的 36px 与居中断言在修复后通过。

## 未跑清单（按停止指令）

- settings.spec.ts 提供商四条（1977 / 2082 / 2183 / 2266 行号以当前文件为准）。
- timeline-stream.spec.ts「无计算泄漏」看门用例（renders current protocol notices in CLI order）。
- packages/server：model.test.ts、credential-edit.test.ts、model-list.test.ts、integration-policy.test.ts。
- packages/core：form.test.ts、tool-todo.test.ts、tool-question.test.ts。
- packages/gui-plugins：pairing 与全部单测。
- packages/app component-tests：plugin-host / plugin-graph / plugin-pages / session-question-dock。

## 失败归因（未处置的 3 条设备切换）

均判定为基线即陈旧的断言（断言与相关产品代码在 HEAD 与工作区一致），非本次八路回归：

1. desktop-devices:8 —— 设备菜单中"本机"项恒带副标题（`servers.current` 指本机连接，与选中设备无关），可访问名为 "This computer Current computer"，`exact: true` 永不匹配（conversation-device.tsx 基线已有）。拟处置：放宽为非 exact/正则；未实施。
2. desktop-devices:63 —— 变体菜单项标签为 i18n 文案 `High`/`Low`，断言仍为小写 id。拟处置：改标签；未实施。
3. desktop-devices:188 —— deck 契约（问题卡在前、权限卡在后，session-composer-region.tsx 基线即有）使未提交的权限卡不渲染；该测试写于 deck 之前。拟处置：按 deck 顺序重排"断连拒绝/重连送达"流程（先提交问题再触权限，分两轮断连）；未实施。

## 其他

- 未升版本、未提交、未推送、未构建桌面、未 ship、未触碰用户窗口/试用副本/生产服务器。
- 根 check 未重跑（收尾前状态 37/37；本次改动仅测试与一处 CSS）。
- 静态 serve 进程已停止；临时 serve 脚本在 `%TEMP%\opencode\e2e-serve-4317`，仓库外。
