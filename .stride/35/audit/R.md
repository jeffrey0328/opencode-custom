# 范围 R 审查：右侧文件工具切换菜单、网页工具、整页打开

本轮只记录有截图或 DOM 属性直接确认的差异。三项补查中，第 1 项（文件工具「文件 ▾」切换菜单）完整对照；第 2 项（网页工具）取得默认空页、地址栏和加载 example.com 后的状态，选元素/批注/加入对话未能在真实应用完成点击；第 3 项（整页打开的返回、并排显示）未能在真实应用重新进入，沿用上一轮 C-11/C-14 的记录并单列原因。

| 编号 | 界面状态 | 原型 | 真实应用 | 类型 | 截图（原型 / 真实） |
|---|---|---|---|---|---|
| R-01 | 右栏文件工具，「文件 ▾」展开的切换菜单 | 菜单顶部分组标签文字为「切换工具」 | 分组标签文字为「工具」 | 文案 | shots/R-p-switch.png / shots/R-r-switch-menu.png |
| R-02 | 右栏文件工具「文件 ▾」按钮本身 | 无障碍名是「切换工作区工具：文件」（带当前工具名），没有 title 属性 | 无障碍名是「切换工作区工具」（不带工具名），且 title 为「切换工作区工具」 | 文案 | shots/R-p-switch.png / shots/R-r-switch-menu.png |
| R-03 | 切换菜单刚打开时首项「文件」的选中/焦点样式 | 首项「文件」整行有浅灰圆角底色高亮，同时右侧有勾 | 首项「文件」只有右侧打勾，没有整行浅灰底色 | 样式 | shots/R-p-switch.png / shots/R-r-switch-menu.png |
| R-04 | 切换菜单点选「网页」后的标签 | 在当前标签内把工具替换为「网页」，不新增标签，标签名变为「网页」 | 原「文件」标签保留，右栏新增一个标签「新建标签页」（浏览器图标），新标签激活，工具头显示「网页」；页面加载后标签名变成网页标题「Example Domain」 | 交互 / 结构 / 文案 | shots/R-p-web.png / shots/R-r-web-switched.png、shots/R-r-web.png、shots/R-r-web-loaded.png |
| R-05 | 切换菜单点选「网页」后的菜单状态 | 选择后菜单关闭 | 选择后菜单仍保持展开，且「网页」一行变为浅灰高亮并显示勾 | 交互 / 样式 | shots/R-p-switch.png、shots/R-p-web.png / shots/R-r-web-switched.png |
| R-06 | 右栏「网页」工具的默认内容区 | 显示内置示例站点：黑豆标志、标题「黑豆」、说明「在不同设备上，接着上次的工作。」、黑色按钮「查看更新记录」 | 显示浏览器空状态：居中地球图标 +「打开页面」+「预览你的应用、阅读文档或浏览网页。」，没有示例站点内容 | 结构 / 内容 | shots/R-p-web.png / shots/R-r-web.png |
| R-07 | 右栏「网页」工具顶部工具条结构 | 只有一行：左侧圆角灰底地址栏（地球图标 + 地址输入 + 「前往网页」箭头按钮），右侧并排「选元素」「加入对话」两个图标按钮 | 分成两层：第一层是浏览器工具条「返回」「前进」「重新加载」+ 地址输入框 + 右侧「⋯ 浏览器选项」；第二层在左侧单独放「选元素」「页面加入对话」两个小按钮，右侧为空 | 结构 / 位置 | shots/R-p-web.png / shots/R-r-web.png、shots/R-r-web-loaded.png |
| R-08 | 网页地址输入框 | 输入框内显示示例地址 `https://blackbean.example/`，左侧是地球图标，右侧有独立的箭头提交按钮「前往网页」 | 新标签页输入框为空，占位文字是未翻译英文「Search or enter address」，左侧是调节滑杆图标，没有箭头提交按钮（按 Enter 才导航）；加载后显示 `https://example.com/`，无障碍名为「浏览器地址」（原型为「网页地址」） | 文案 / 结构 | shots/R-p-web.png / shots/R-r-web.png、shots/R-r-web-loaded.png |
| R-09 | 「选元素」「加入对话」按钮的位置和尺寸 | 位于地址栏同一行右侧，两个 32×32 方形图标按钮；第一个图标是虚线取景框加鼠标指针；文案/无障碍名为「选元素」「加入对话」，并带同名 title | 位于浏览器工具条下一行左侧，两个 34×24 的矮按钮；第一个图标是虚线取景框（没有指针部分）；第二个无障碍名为「页面加入对话」（不是「加入对话」），两个按钮都没有 title 属性 | 位置 / 尺寸 / 图标 / 文案 | shots/R-p-web.png / shots/R-r-web.png |
| R-10 | 「选元素」「页面加入对话」的可用状态 | 默认打开示例站点时两个按钮均可点击（不置灰） | 新标签页空状态「打开页面」下两个按钮均为 `disabled` 置灰；在地址栏输入 https://example.com 并回车加载后，两个按钮才变为可用（DOM 中 disabled 由 true 变 false） | 交互 | shots/R-p-web.png / shots/R-r-web.png、shots/R-r-web-loaded.png |
| R-11 | 右侧工具头「整页打开」按钮 | 无障碍名和 tooltip 文字都是「整页打开」 | 无障碍名为「在独立标签页打开」，没有「整页打开」字样 | 文案 | shots/R-p-file.png、shots/R-p-overlay-file.png / shots/R-r-file2.png、shots/R-r-web.png（扩张图标位置可见） |

## 无法在真实应用中打开或复验的状态

- **网页工具「选元素」模式、选中元素后的批注面板、点击「加入对话」后的结果**：本轮未取得真实应用截图。
  - 现象与原因：在真实应用地址栏输入 `https://example.com` 回车后，嵌入式浏览器作为独立 CDP page 出现；后续 `keep` 运行的选择器（`css:button[aria-label="选元素"]`）连到了 `https://example.com/` 这个 guest page（该页没有侧栏，截图 `shots/R-r-now.png` 实为 guest 页面而非应用主窗口），导致点击超时「waiting for locator(...).first」；没有继续重试。原型对应截图已备好：`shots/R-p-web-inspect.png`（选元素模式：按钮深色按下、网站蓝框、提示「点选网页内容 · Esc 退出」）、`shots/R-p-web-selected.png`（批注面板：标题「标题 · 黑豆」、按钮「取消选择」、输入占位「添加批注（可选）…」、「重新选择」、深色「加入对话」）、`shots/R-p-web-attached.png`（引用条目进入对话输入框）。
- **整页打开后的返回「返回」、并排显示「在右侧并排显示」**：本轮未能进入真实应用整页状态重拍；原型截图已备好：`shots/R-p-overlay-file.png`（整页文件页：返回「返回」、标题「文件」、右侧「在右侧并排显示」按钮）、`shots/R-p-overlay-dock.png`（并排显示后右栏保留同一「文件」标签）、`shots/R-p-overlay-back.png`（返回后回到原对话与右栏）。真实应用整页状态的已知记录沿用上一轮 C 审查：C-11（真实返回按钮为「返回对话」、标题为「工作区」、选择列表靠左且缺少分隔线和「拓展」）与 C-14（整页点「在右侧并排显示」后右栏出现空白「新页面」选择列表标签，原「打开文件」标签保留）。本轮没有新的真实截图可补充。
- **真实窗口干扰记录**：多次调用时窗口被最小化为 `iconic`，Playwright 截图等待字体加载后超时 5000ms；`R-run.py` 用 `ShowWindow(SW_RESTORE)` 恢复后截图成功。另外 `real.py` 的 `HOME="/index.html"` 在本轮会落到空白页（仅剩图标 sprite 宿主，无内容），必须导航到 `http://localhost:5173/`；加载期间还遇到 Vite「Bundling in progress」和源码 HMR 重载，期间截图会落在启动黑豆标志页。上述环境问题不记为界面差异。

## 本轮新增脚本与截图

- 辅助脚本：`R-run.py`（在共享窗口锁内执行步骤、恢复最小化窗口、支持 `setup:文件` 与 `shot:` 多点截图）、`R-steps.txt`（临时步骤文件）。
- 原型截图：`shots/R-p-file.png`、`shots/R-p-switch.png`、`shots/R-p-web.png`、`shots/R-p-web-inspect.png`、`shots/R-p-web-selected.png`、`shots/R-p-web-attached.png`、`shots/R-p-overlay-file.png`、`shots/R-p-overlay-dock.png`、`shots/R-p-overlay-back.png`。
- 真实应用截图：`shots/R-r-file.png`、`shots/R-r-file2.png`、`shots/R-r-switch-menu.png`、`shots/R-r-switch-menu2.png`、`shots/R-r-web-switched.png`、`shots/R-r-web.png`、`shots/R-r-web-loaded.png`、`shots/R-r-probe.png`、`shots/R-r-now.png`（误连到 guest 页面的证据）。
