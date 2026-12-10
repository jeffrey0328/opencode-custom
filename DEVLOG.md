# 更新日志

## 2026-12-10

- 改了什么：新建对话页的侧边面板区补齐工作（T11–T15）进行到 T12：T11 已合入（新建标签页视图、草稿会话访问器、`draft_side_region` 开关）；T12「草稿上的浏览器面板」代码已写完并提交到分支 `opencode/task-12-browser-draft-eee3`，但草稿路径尚未实机验证，任务仍是进行中。T13（终端）、T14（提升为对话时标签带过去）、T15（免安装版实机走查录像）未开始。
- 为何：用户要求新建对话页的侧边区与对话里一样可用（文件、审查、终端、浏览器），换另一台电脑接着做，先把分支推上去、不动主干。
- 现状（T12）：浏览器面板声明了可在新建对话页使用，主进程新增只在本机、不走服务器的免会话窗格；会话路径的浏览器组件测试 107/107 通过，类型检查通过。尚未证明的是草稿上「新建标签页输入网址 → 真的打开网页」，上一轮排查时临时加的三处调试输出已删除，没有留下结论。本次一并提交的未完成改动：窗口侧在没有当前会话时改用草稿上下文唤醒与切换（`wakeCurrent`、按键切换），并把 `draftPane` 提到模块级；这些尚未实机验证。
- 下一步：
  1. 在免安装版（隔离的家目录）里复现：草稿 → 打开侧边区 → 新建标签页 → 输入网址，看窗口侧的草稿附加路径（`model.ts` 里依据 `sessions.draft()` 的附加副作用）是否真的触发、`draftPane` 各条件（空 id、有位置、本机或内置服务器、`draft_side_region` 开关、服务器兼容）哪一条不成立，以及主进程登记是否收到草稿目标。
  2. 通过后补单元测试（草稿变体的解码、草稿选择器）与草稿区域组件测试，把结果写进 `.tasks/T12.md`，把 `.tasks/index.md` 里 T12 改为已完成并走验收。
  3. 之后依次做 T13、T14、T15，规格见各自的任务文件。
- 本机未提交且不该提交的东西：根目录两个录屏 `t11-draft-new-tab*.mp4`、`packages/cli/.bun-cache/`、`bun.lock` 的行尾差异；这些没有进分支。
- 涉及：`packages/gui-plugins/src/browser/{model,pane,ipc,connection,main,renderer}`、`panel.fixture.tsx`、`.tasks/T12.md`、`.tasks/index.md`、`DEVLOG.md`。

## 2026-12-09

- 改了什么：排序修复合并：权限规则变更不再算对话活动或项目活动。桌面端内置浏览器插件附加到当前显示的会话时会让服务器授予浏览器权限，这条权限设置变更原来会刷新会话更新时间并把项目顶到最前；现在只写权限本身。打开/阅读对话不再改变项目顺序与侧栏位置；真实消息、运行步骤、重命名、归档照常排序。补核心回归（含真实浏览器附加请求）与首页/侧栏 e2e，mock 的活动规则与真实服务器对齐。
- 为何：用户反馈「点一个已经完成的对话会跑到最上面」；隔离真实服务器抓写入日志定位到权限授予这一步，修复前后对照明确。
- 涉及：`packages/core/src/session/projector.ts`、`packages/core/src/location-lifecycle.ts`、`packages/core/test/project-activate.test.ts`、`packages/app/e2e/regression/home.spec.ts`、`packages/app/e2e/regression/tabs.spec.ts`、`packages/app/e2e/utils/mock-server.ts`、`.tasks/T9.md`、`.tasks/T9-round2.md`、`.tasks/index.md`。

- 改了什么：站点发布脚本加固为双表面保证：GitHub 发布建完立即回读资产列表（安装包＋清单齐全才通过），与站点清单回读一起构成脚本内双验收；任一面缺失即报错并保留构建产物供续传；开跑时若发现站点领先而 GitHub 缺版本，直接从站点自有安装包补建发布，不重新构建。仓库说明同步「功能发版一律走站点脚本、本地脚本仅开发迭代」。
- 为何：用户要求以后发版保证同时到私人服务器与 GitHub；原脚本只断言站点，GitHub 回读与续传靠人。
- 涉及：`packages/desktop/script/publish-site.ts`、`packages/desktop/README.md`、`DEVLOG.md`。

- 改了什么：新建对话页有了右侧面板区开关与面板条：只列工作区类面板（文件浏览、审查的 git/分支范围），面板经新增的 `newSession` 声明 opting in；草稿上下文用新建对话页真实状态构造，空 id 与草稿键形两条约定写进接口文档，仅 opting in 的面板可见，第三方拓展零破坏；面板条开合与选中仅存内存。文件与审查改按渲染时拿到的上下文行动；草稿上下文在 setup 时读一次标签键，避免提升为对话时标签被替换导致抛错。
- 为何：用户要求新建对话页就能开侧边面板区，且拓展包能声明面板的显示范围；实测除终端外多数面板是「对话的函数」，经用户拍板收窄为工作区类面板。
- 涉及：`packages/plugin/src/gui/registries.ts`、`host-apis.ts`、`packages/app/src/new-session/*`、`packages/app/src/runtime/plugin/*`、`packages/gui-plugins/src/file/*`、`review/*`、组件测试与夹具、`DEVLOG.md`。

- 改了什么：标题栏拓展按钮新增 `sessionOnly` 声明：写了就只在路由到对话时显示（首页、新建对话页及其余路由隐藏），不写维持各页都显示；水平排与竖排页脚都跟路由。
- 为何：用户要求拓展包能在代码里声明按钮「只在对话中显示还是新建对话时就显示」。
- 涉及：`packages/plugin/src/gui/registries.ts`、`packages/app/src/runtime/plugin/titlebar-items.tsx`、组件测试与夹具、`packages/gui-plugins/README.md`、`DEVLOG.md`。

- 改了什么：新增自建更新站点通道。电脑端启动时按「站点地址文件 > GitHub 令牌文件 > 本机更新目录」的顺序选更新源；站点地址文件只接受 https 地址。新增 `publish:site` 发布脚本：与本地打包共用构建与免安装版冒烟测试，发布时站点只保留最新安装包、GitHub 发布保留全部历史版本。站点基础设施已在腾讯云上海轻量服务器就位：`app.jeffrey-hub-private.com` 解析、nginx 静态站点、Let's Encrypt 证书自动续期、本机专用上传密钥。
- 为何：GitHub 下载安装包在国内网络下反复被掐断（一次四分钟后连接关闭、重试仅约 108KB/秒），用户要求改走自建站点，并约定站点留最新、GitHub 留历史。
- 涉及：`packages/gui-plugins/src/updater/main.ts`、`platform.ts`、`local-feed.ts` 及其测试、`packages/desktop/script/release-build.ts`、`publish-local.ts`、`publish-site.ts`、`local.example.md`、`packages/desktop/README.md`、`.gitignore`。

- 改了什么：对话侧栏三处修复合并并发版：失败的对话点开后红点立即清除、离开后不复现；项目收起时仍显示等你 permission／回答、未读失败、未读完成的对话；铃铛通知条目按两行撑高并留上下间隔。「点开对话不算项目活动」的排序修复仍在进行（T9），本版未包含。
- 为何：用户 2026-12-08 夜反馈四处问题，前三处验收通过（「除了排序都没问题」），排序一处继续改。
- 涉及：`packages/app/src/shell/conversation-sidebar.tsx`、`packages/app/e2e/regression/tabs.spec.ts`、`.tasks/T7.md`、`.tasks/T8.md`、`.tasks/T10.md`、`.tasks/index.md`。

## 2026-12-08

- 改了什么：仓库规则和说明页里的远端命名改成与实际一致：本仓库的主干和推送目标都是 `origin`；上游远端本机未配置，规则改为比对上游时先添加官方仓库远端，再对其 `dev` 分支做差异比较。
- 为何：拉取更新时发现规则写的是 `custom` 远端，而本机只有指向本仓库的 `origin`；用户选择更新规则以匹配实际配置。
- 涉及：`AGENTS.md`、`README.md`、`README-EN.md`、`DEVLOG.md`。

## 2026-12-07

- 自定义服务商改为常驻功能：删除 `custom_providers` 开关，设置页和连接弹窗不再按开关显示入口，配置接口不再按开关忽略 `providers` 写入。
- 本地通道的 Windows 电脑端可通过本机保存的只读凭证检查私有仓库发布页。旧版可从原来的本机更新目录安装过渡版；新版本未配置凭证时仍检查该目录。

## 2026-12-05 20:50 +08

- 改了什么：对话迁到另一个检出的主目录时，项目主路径改成那个文件夹，侧栏名字跟着走。本机更新打包固定用最新渠道、同版本命令行，打完先开免安装版，等到它自己的后台服务应答才放进更新通道。
- 为何：上次发出的安装包打不开，侧栏仍显示旧文件夹名；用户要求能锁进脚本的都锁死，出包先测免安装版。
- 涉及：对话迁移、电脑端本机更新脚本、仓库规则、`DEVLOG.md`。

## 2026-12-05 19:32 +08

- 改了什么：本机更新打包改到项目盘上完成，再拷进更新通道，避免系统盘空间不够时打安装包失败。
- 为何：发出本机更新时系统盘只剩约 1.4 吉，打包内存映射失败。
- 涉及：电脑端本机更新脚本、`DEVLOG.md`。

## 2026-12-05 19:17 +08

- 改了什么：对话侧栏左侧图标栏加上常驻更新入口。没有更新时是安静图标，有更新时带圆点；点一下，没更新就检查，有更新就安装。
- 为何：用户关掉更新提示后，需要还能从左侧图标栏再进去更新。
- 涉及：对话侧栏、更新插件、界面文案、`DEVLOG.md`。

## 2026-12-05 19:01 +08

- 改了什么：对话迁到另一个检出的主目录时，项目主路径跟着走，显示名随文件夹名更新；对话仍只属于这一个项目。
- 为何：用户指出复制后侧栏仍显示旧文件夹名，按理应自动更新，且一个对话不能挂在两个项目下。
- 涉及：`packages/core/src/session/move.ts`、`packages/core/test/session-move.test.ts`、`DEVLOG.md`。

## 2026-12-05 18:45 +08

- 改了什么：删掉给官方提改动用的贡献说明，以及官方安全漏洞举报说明。许可文件保留。
- 为何：用户看到仓库页上这三项后，要求删掉贡献说明和安全政策。
- 涉及：`CONTRIBUTING.md`、`SECURITY.md`、`DEVLOG.md`。

## 2026-12-05 18:42 +08

- 改了什么：说明页补上本仓库的安装（`bun install` 与开发命令）和打包（电脑端本机更新通道）。
- 为何：用户要求说明页包含怎么安装、怎么打包。
- 涉及：`README.md`、`README-EN.md`、`DEVLOG.md`。

## 2026-12-05 18:41 +08

- 改了什么：说明页改成介绍本仓库：私人定制检出、与官方无隶属关系、本机改动范围、主干和基线分支；去掉官方产品安装与社区入口。
- 为何：用户要求按官方「基于 OpenCode 开发」那条，把说明页改成介绍这个项目。
- 涉及：`README.md`、`README-EN.md`、`DEVLOG.md`。

## 2026-12-05 18:34 +08

- 改了什么：按工作流程把本仓库主干定为 `main`，说明页只留中文默认页和英文对照页，其余语种说明页删除；项目守则写明本仓主干、远程和基线分支，并补中文进度日志。
- 为何：用户要求按工作流程配置本仓库，默认分支用 `main`，不要自起名字，也不要推多余文件。
- 涉及：`README.md`、`README-EN.md`、`AGENTS.md`、`DEVLOG.md`；删除根目录其余语种说明页。
