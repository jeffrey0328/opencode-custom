# 第四稿比对：最终剩余差异

判定方式：`.stride/35/judge-styles.py` 逐属性比对原型与实包（9 个状态）。

总数：**1008 → 635**（上轮 634；本轮按第四稿微调右栏文件页，新增 1 项为有意去掉的树列圆角，见下）。

| 状态 | 剩余 |
| --- | --- |
| home | 59 |
| chat | 67 |
| side-chooser | 82 |
| side-files | 87 |
| overlay | 23 |
| settings | 73 |
| picker | 74 |
| question | 87 |
| permission | 83 |

## 本轮微调（右栏文件页）

- 页签可见文字改为工具名 Files（无障碍名仍是文件名），关闭按钮不变。
- 树列去掉内层圆角卡片（border-radius: 12px → 0，底色仍为 #f7f7f8）、筛选输入框和文件夹菜单；项目名 12/600 #202123，行高 30、圆角 8、选中 #e8e9eb，无改动的行不再被变更加号遮住名字末尾。筛选改由命令面板完成。
- 文档列去掉内层白卡、边框和 code/copy/more 图标行，只留 12/400 #686a70 文件名与内容；媒体预览保留播放/缩放/全屏工具条。
- 左侧工具头、页签条、面板底色保持 #f8f8f9；树列 1 项差异即为有意去掉的 border-radius 12px。

## 本轮关闭

- G1 侧栏：底色 `#f7f7f8`、右分隔线 `#eeeef0`、底部 12px。
- G2 会话搜索：输入字色 `#202124`、键位图例 `#686a71`，`Ctrl K` / `Ctrl N` 中间留空格。
- G3 标题栏：首页与会话共用 63px、透明、左 23 右 18、间距 8；面包屑 14/400 `#56575c`，斜杠 14/400 `#b3b4ba` 左右 5px，标题 13/550；会话标题栏独立成 63px 栏（时间线头部传送进去），聊天列 698px。
- G4 首页：欢迎区、品牌字标、设备标签、项目选择、输入框（14/21、内边距 14/17/10、26px 圆角）、控制条（36 高、右侧发送）、最近会话行。
- G5 侧栏列表：会话行 13/400 `#1e1f22`、38 高、10 圆角，选中 550 + `rgba(23,24,32,0.04)`；分组标题 12/500；项目行 36 高；文件夹图标 18；启动行 42；页脚 36。
- G7 右卡片：58px 页签条（36 高页签、12px 字）、44px 工具头、132 + 226 文件分栏（树列维持产品可拖拽宽度，见下）、18px 圆角、`#f8f8f9` 底、页签条下 1px 线。
- G8 独立整页：隐藏应用标题栏，覆盖层从 0 起铺满；63px 头（18/15、间距 8、1px 底线），正文 24/28，返回按钮 36 高、9px 圆角、`#3f4147`。
- G11 问题/权限卡片：698 宽、边框 `#dedfe3`、底边 14、头图标与按钮 36 高、23px 圆角、14/21 正文。
- P1 模型选择器：518 宽、20 圆角、20 内边距、白底、`0 25px 80px rgba(0,0,0,.133)` 阴影并垂直居中；标题 19/630/-0.035em；搜索 478×41、13 圆角、`#f4f4f5`、`#707279`、12 内边距、8 间距；提供商行 470×46、11 圆角、12 内边距、12 间距、13/400 `#202123`，模型数 12 `#686a70`、右箭头（隐藏选中勾）；底部 `#292a2d` 全宽 470×44「Add provider」17 内边距、8 间距、13/550；快捷键提示行 11/16 灰。`bean-providers`、`mobile-model-pickers` 32 例全部按新形态通过，未削弱断言。
- P2 右栏文件态：卡片 `#f8f8f9`、y63、h775、圆角 18；标签条 58 高、12/12 内边距、4 间距；sheet 36 高、10 圆角、`#eeeff1`、14/400 `#1d1e20`；工具头 y139、44 高、宽=卡宽−36、13/400；文件树列 132（可拖拽）、12 圆角、`#f7f7f8`、10/6 内边距、13/400，长名省略号截断；文档列 12/7 内边距随卡伸缩；分隔条 14 宽、高 775。
- P3 主区 light 底色 `#ffffff`（`--bean-base`），侧栏 `#f7f7f8` 不变；首页品牌 glyph 按原型 `overflow: visible`，字标 31/650、副字 15/500/.035em 保持。

## 剩余差异（按性质）

### A. 原生窗口（不可比对）

- 除 overlay 外，每个状态 2 项：`win`、`winSvg`。原型用固定 SVG 画窗口按钮，实包是原生窗口控件。

### B. 映射 / 数据 / 静态度量伪差

- `titlebar.margin-right` 198：原生窗口控件预留（标题栏右侧让出按钮区）。
- `caption` / `captionTopic` / `overlayBack` / `overlayTopic` 的宽高：原型文案是中文（`返回`、`黑豆`、`文件`），实包是英文（`Back to conversation`、`smoke-project`、`Files`）。
- `projectName` / `project` / `projectFolder` / `row` / `rowTime` / `footMore`：原型项目名“黑豆”与行数据、时间文案不同；`row.padding-left 37` 是列表行映射（原型取到的是无时间行）。
- `searchInput` / `searchKbd` 宽 1–1.3px：字面宽度差（`Ctrl K` 字距）。
- `welcome` / `brand*` / `tag` / `projectChoice` / `recent*` / `compose*` / `sendrow*` 的 y/height：首页草稿按内容垂直居中，原型最近会话 3–4 条、实包 2 条，整块高度不同；`composeModel` 宽 176 vs 65 是模型名文案不同（`Claude Opus 4.6` vs `Opus 4.6`）。
- `side` / `sheet` / `sheetActive` / `paneheadButton` / `tree` / `document` / `splitterRight`：右卡片在外壳里的包裹层与原型 `.side` 不是同一节点；页签触发的内边距被共享组件 `tabs.css` 的 `padding: 0 !important` 固定在 0，页签宽 72 vs 99 无法在不改共享组件的情况下对齐。文件分栏已按原型 132/226 落位（树列可拖拽），剩余为高度（原型卡片内容超出卡片底边，实包按卡片高度裁到 637 vs 681）与页签宽度（文件名长度不同、共享组件内边距固定）。
- `chat` / `bubble` / `answer`：原型是单段示例消息，实包是完整转录（含模型标记、工具行），行高/外边距/`padding-left` 属结构差。
- `requestCard` / `requestOption` / `ownAnswerInput` / `requestCardH3` / `requestFootDark`：卡片位于 12px 停靠区内，原型按 123px 消息边距定位；原型示例选项更多，卡片更高；`ownAnswerInput` 宽差来自卡片内边距。
- `requestHeadIco`（permission）`margin-left 350`：映射到右侧折叠按钮，原型取到左侧图标。
- `overlay.min-height` / `overlayHead.min-height`：`auto` 与 `0` 的写法差，不影响盒子。
- `aside.min-height`、`compose.min-height`、`composeEditor.min-height` 等：`auto` 与 `0` 的写法差，不影响绘制。

### C. 本轮 G 清单之外

- `settings` 73：设置页标题字号与设置弹层（G 清单未包含）。
- `picker` 129：模型选择器 518 卡片、`modelSearch`、`addProvider`、`providerRow`（G 清单未包含）。
- `question` / `permission` 中的 `chat` / `bubble` / `answer`：同 B 的转录结构差。
