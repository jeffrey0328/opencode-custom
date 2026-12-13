# 工作区与提供商「整页覆盖」交接（2026-12-14 更新）

## 现状（第四稿原型，`.stride/28/desktop.html`，由 `build.py` 生成）

用户已定的方向：

- 顶部标签行永久取消（`pageTabs` 已删）。对话始终是主区域。
- 整页覆盖（`.overlay`）只占主区及右侧工作区，左侧边栏可见可用；「返回」恢复原布局，点左侧对话、新对话或首页退出整页。
- 左侧「拓展」按钮右边弹出已启用页面菜单，选择后整页打开。再点按钮、点外部或 Esc 收起。
- 右侧边栏保留自己的标签栏：先建「新页面」标签、标签内选工具、多标签切换、单独关、关尽收起回焦点；溢出自动滚到当前标签（`sideTabScroll` 记忆）。
- 右侧标签可「整页打开」（`detachSide` → overlay）；整页可「在右侧并排显示」（`overlayDock` → 右侧标签）。空的选择标签也有整页打开入口。
- 文件页左右分栏：左文件列表、右打开的文件；右侧紧凑版与整页版同结构；滚动位置按内容区记忆（`.side .document` / `.overlayBody .document`）。
- 加入引用（网页加入对话等）会退出整页回到对话，保证引用可见。
- Esc：整页内先收拓展再返回；右侧先收拓展再关临时标签。

提供商（`preferences.js` / `models.js`）：

- 名字都不进请求；请求只认接口地址、凭据、模型 ID。
- 添加只填一个名称。预设服务名称固定，同一家不同订阅都用「添加提供商」添加，详情不设「添加连接」。显示名称在设置详情原位编辑；提供商名称不可修改。列表、搜索、输入框按订阅区分同款模型。
- 预设按支持情况提供示例登录或密钥接入；自定义仅密钥。协议：OpenAI Chat Completions、OpenAI Responses、Anthropic Messages、Google Gemini。原型离线，不验证真实接口和密钥。
- 自定义模型默认手填一行，可增删多行；填写地址及示例密钥后可在「获取模型」多选填入，不覆盖手填内容，按模型 ID 去重。逐模型配置显示名、最大上下文、思考强度（关闭、低、中、高、超高、最大）。「最大」独立于「超高」，按模型配置显示。
- 移除提供商有确认模态，只移该条连接；索引重映射（`dropProvider` 处理 model/prefs/effort/thinkingOff）；至少保留一家。
- 模型选择器列表底部「添加提供商」（`pickerAddProvider`）；完成或取消都回到选择器接着选（`pickerReturn` / `closeLayer`）。
- 列表/选择器行：连接名与服务名不同时才并列显示。

## 验证

- 快：`python -X utf8 .stride/28/workspace-check.py` —— 工作区、提供商、模型及设置交互。
- 全：`python -X utf8 .stride/28/verify.py` —— 整份原型回归。
- 改源码后先 `python -X utf8 .stride/28/build.py`。
- 表单内非提交按钮必须 `type="button"`（点击分发器跳过 form 内 submit 型按钮）。

## 未决与下一步

1. 等用户确认这版原型；确认前不动正式程序。
2. 确认后：正式程序工作区（`packages/app/src/runtime/plugin/` 等）与提供商流程重对齐到这版；验收标准 1745 中「修改提供商名称」一句与用户新决定冲突，对齐时一并修订。
3. 本轮用户要求停止子代理，由主对话直接修改和验证原型。
4. 工作分支 `opencode/task-495-bean-preview-edbeb`；改动未提交，提交时只暂存本块文件，标题带 (#35)。

## 文件

- 源码：`.stride/28/desktop.template.html`、`workspace.js`、`workspace.css`、`preferences.js`、`models.js`
- 生成：`.stride/28/desktop.html`（勿手改）
- 回归：`.stride/28/verify.py`；快速：`.stride/28/workspace-check.py`
