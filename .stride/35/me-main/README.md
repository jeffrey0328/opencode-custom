# 产品侧取数（主对话用）

- `prod-styles.json`：九个状态的计算样式，键与 `.stride/35/proto-styles.json` 同语义；含 `_map`（每键到产品选择器/说明）、`_missing`、`_coverage`。
- `prod-<state>.png`：1286×852 整窗截图。
- `map.md`：覆盖率与逐键映射表。
- `state-*.json`、`map-*.json`：采集中间件；`aggregate.py` 可重新合并。
- 采集脚本当时放在 `packages/app/e2e/regression/zz-measure-prod.spec.ts`，采集后已删除，未改产品源码/CSS。

入口：`windows-menu.html?server=127.0.0.1:4096`，platform desktop / os windows；`mockStressTimeline`（smoke-project）用于 home/chat/side-*，`mockWorkspace(RequestDocks)` 用于 question/permission；settings/picker 在 home 上打开。viewport 1286×852，rect 为视口坐标。

覆盖：home 40 键 / chat 32 / side-chooser 51 / side-files 50 / overlay 19 / settings 49 / picker 44 / question 38 / permission 37；除 `win`、`winSvg`（原生 Windows 窗口控件，不在 DOM）外全部取到。

数据口径需注意：

- 当前工作树包含进行中的 63px 独立标题栏改动；home 的 `titlebar`/`caption` 取 `h1.conversation-caption`（63 高、810 宽），chat/side/question/permission 的 `titlebar` 取新的 `[data-slot=session-titlebar]`（1008×63），`caption` 取其中的标题行。
- `launch2` 是 `.conversation-action` 的第 2 个（index 1）；`answer` 取第一个 `[data-component="text-part"]`。
- home/side/settings/picker 只有 2 条最近对话（原型 4 条），整体块高与位置会相差（`welcome` 435 vs 527、`recent` 118 vs 210）。
- picker 是当前 680 宽命令面板（mock 只有 1 个提供商），不是第四稿 518 卡片；`modelPicker` 为 680×126。
- question/permission 的会话预置 1 条用户 + 1 条助手消息，以便取到 `chat`/`bubble`/`answer`；卡片本身为 RequestDocks 数据。
- side-* 的侧栏在标题栏下 14px（y=77），原型为 63；`side` 取 `#review-panel`（404×747），`tree`/`document` 为文件树与预览。
- 产品标题栏右侧目前同时有旧审查图标与新分栏开关两个图标（另一位代理正在删旧图标）。
