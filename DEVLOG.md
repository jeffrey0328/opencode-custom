# 更新日志

## 2026-12-15

- 改了什么：按第四稿原型逐项校准电脑端界面。左栏与首页的设备菜单、搜索结果分组、对话行操作、收起侧栏面包屑和项目选择恢复原型形态；删除对话标题栏多余的详情入口。输入框智能体改为中文并在模型按钮前恢复星形图标与档位间距。模型选择器去掉筛选按钮，提供商行、模型行和思考强度菜单按原型呈现，真实模型不支持的档位不伪造。
- 改了什么：提供商添加改为设置页内表单，固定服务名、可编辑显示名称、直接填写 API 密钥；同一家可添加多条连接，保存后进入新连接详情。自定义提供商补上名称、协议类型、最大上下文和添加按钮。从模型选择器添加也复用同一表单，完成后保留搜索内容并回选新模型。工作区工具切换改为在当前标签内替换，标签页脚、文件与终端名称、整页入口按原型调整；网页工具栏改为单行地址、选元素和加入对话，浏览器导航收入选项菜单。邀请设备改为一次性链接弹窗，手机扫码仍保留独立入口。问题卡与权限卡一次只展开一张，另一张保留标题与独立待处理状态，权限始终允许只按后端真实授权范围显示。外观三种字体改下拉，快捷键和「更多」菜单恢复原型文案与间距。版本同步升到 2.4.10。
- 为何：免安装版虽然功能上接近原型，但仍有添加提供商流程、标题栏、请求卡、工作区、字体控件和一批未翻译文案不一致。
- 改了什么（补充）：卡片按用户要求改叠放（一次只显示最前一张，问题卡多题逐题下一题，处理完权限卡才出现）；补齐应用文案表缺失的通用按钮文案修复卡片渲染崩溃；数据/状态/缓存目录也归入 `~/.blackbean`（data/state/cache 子目录），首启自动从旧 `~/.local/share/opencode`、`~/.local/state/opencode` 复制迁移、保留旧目录、不覆盖已有，显式 XDG 优先；同步更新客户端服务发现、桌面后台/日志、仿真、启动基准的默认回退路径。
- 现状：根检查 37 包通过；相关页面回归复跑后全部通过；卡片回归 23/23、util 7/7、client 回退 3/3、core preload 3/3、浏览器启动动画用例通过。已用 `ship` 发布 2.4.10 与 2.5.0 到自建更新站与 GitHub 发布页并回读确认（当前 latest 2.5.0）；安装由用户在应用内触发。手机网页实时更新立为任务 #38 待办。详见 `.stride/35/result.md` 与 `.stride/35/audit/`。
- 涉及：`packages/app/src`、`packages/session-ui/src/components/dock-prompt.tsx`、`packages/gui-plugins/src/{pairing,browser,details,file,terminal}`、相关回归测试、各包版本号与 `.stride/35/audit/`。

## 2026-12-11

- 改了什么：修复更新器在纯数字版本号下读不到更新源配置的问题。此前只有版本号带 `-local.<时间戳>` 的构建才会读取 `update-feed-url` 和 GitHub 令牌文件；发版改成纯数字（如 `2.4.6`）后，装上第一个纯数字版本，应用就会忽略这两个文件、回到默认更新源，再也拉不到自建更新站的更新。现在纯数字和带后缀两种版本号都会读取。
- 为何：发布流程改为纯数字版本号时（`a2d76e4b`）没有同步这处判断，排查电脑端拉不到更新时读代码发现。
- 现状：加了一条表格式测试，覆盖纯数字、带 `-local` 后缀、测试版和写法不全的版本号；`gui-plugins` 类型检查、根目录检查（38 项）、变更检查均通过；PR #26 已合入主干。2.4.6 尚未发布到更新站和 GitHub；这台电脑还没有 `update-feed-url`，仍走 GitHub 令牌渠道，所以现在检查更新会报缺 `latest.yml`。
- 下一步：写发布说明后执行 `bun run ship`；发布后给这台电脑写 `update-feed-url`、把令牌文件改名停用并重启一次应用，之后从更新站更新。另有 `packages/plugins/stats` 的版本还是 `0.0.0`，没有跟着升到 2.4.6，待定是否对齐。
- 涉及：`packages/gui-plugins/src/updater/local-feed.ts`、`local-feed.test.ts`、`DEVLOG.md`。

- 改了什么（18:15 到 18:44，直接推到主干）：版本号升到 2.4.6（34 个 `package.json` 同步）；发版改为纯数字版本号，发布版本就是 `packages/desktop/package.json` 的 `version`，必须比更新站现在的版本高，安装包叫 `opencode-<版本>.exe`；`bun run ship` 必须带 `--notes-file`（手写发布说明），没有说明不能发布；GitHub 发布页现在只放安装包，不放 `latest.yml`，应用从更新站的 `latest.yml` 判断新版本；`publish:local` 的开发构建仍带 `-local.<时间戳>`，不上线。两份 README 同步写了发布流程和更新源顺序，随后去掉了对 `opencode/main` 基线分支的描述。
- 为何：提交说明没写原因，这里不替它补。
- 现状：中间有一对提交先停止跟踪 `.opencode` 又在一分钟后撤回，最终没有变化。更新器里判断本地渠道的版本号写法当时没有跟着改，这是后面 PR #26 修的那处缺陷。
- 涉及：`AGENTS.md`、`packages/desktop/README.md`、`packages/desktop/script/publish-site.ts`、`release-build.ts`、`ship.ts`、`README.md`、`README-EN.md`，以及所有包的 `package.json`。

- 改了什么（16:19，PR #25）：新增 `bun run ship`，在 `packages/desktop` 下一条命令把当前提交发布到自建更新站（只留最新安装包）和 GitHub 发布页（保留全部历史版本），两边都回读验证，并清理构建残留（`bun.lock` 的行尾差异、`packages/cli/.bun-cache/`、临时目录）。`AGENTS.md` 的发布规则同步改为用 `ship`。
- 为何：发版要同时到更新站和 GitHub，之前靠人分两步做。
- 涉及：`packages/desktop/script/ship.ts`、`packages/desktop/package.json`、`AGENTS.md`。

- 改了什么（16:10，PR #24）：`AGENTS.md` 规定本地检查（`bun run check`、GUI 包的 `lint:changed`、所改区域的测试）通过后即可合并，不等 GitHub CI。
- 为何：这个仓库的 `check-standards` 和 `check-compliance` 会去读它没有的 `dev` 分支，总是失败，`unit (linux)` 一直停在等待。
- 涉及：`AGENTS.md`。

- 改了什么（16:08，PR #23）：权限和提问改为先选再确认。单选题点选或按数字键不再直接提交；权限卡片把「允许一次」「始终允许」「拒绝」列成选项，由一个「确认」按钮提交。同一个 PR 里统计扩展的输出速度改为从第一个字开始算，不含等待首字的时间；会话的统计页签按轮次分组，以用户提问和空闲标记为界。`AGENTS.md` 新增规则：影响界面的改动要录一段短视频并给出路径。
- 涉及：`packages/app/src/session/requests/session-permission-dock.tsx`、`session-question-dock-classic.tsx`、`packages/session-ui/src/components/message-part.css`、对应的 e2e 与组件测试、`packages/plugins/stats/src/*`（新增 `turn.ts`）、`AGENTS.md`。

- 改了什么（09:24，PR #22）：`AGENTS.md` 不再写「agent 基线分支是 `opencode/main`」，主干只说 `main`。
- 涉及：`AGENTS.md`。

- 改了什么（08:21，PR #20，4 个提交）：① GUI 插件页：插件可注册一个 `Page` 和带 `page` 的标题栏按钮，由宿主负责打开、按下态、切换和返回，路由为 `/plugin/<插件>/<页面>`，对话侧栏里现在也会显示插件的标题栏按钮；没有插件提供页面时不起作用，所以没加开关。② 删除内置的 `context` 插件及其测试和引用。③ 新增内置技能 `extend`（一个 Markdown 文件，讲清所有不改应用就能扩展 OpenCode 的方式），带一条测试，在它写的 GUI 模块列表与 `modules.ts` 不一致时失败，并在 `AGENTS.md` 加规则要求保持它不过期。④ 新增 `packages/plugins/stats`：非原生扩展，每个对话有侧栏面板，另有全部对话的总览页（默认最新 50 个，可看全部），只显示真实数值。
- 现状：PR 里写的验证是 `bun run check` 38 项通过、统计包 88 个测试通过、隔离环境里用 58 个伪造对话核对总览页数字与独立算出的结果一致；当时本机 `lint:changed` 没能跑，改跑了 oxlint 和 gui-plugins 的 ast-grep 扫描。
- 涉及：`packages/plugin/src/gui/*`、`packages/app/src/runtime/plugin/*`、`packages/core/src/plugin/skill/extend.md`、`packages/plugins/stats/*`。

## 2026-12-10

- 改了什么：T12「草稿上的浏览器面板」实机验证通过并修好一个缺陷，等你验收。草稿的新建标签页现在有完整的浏览器栏，输入网址能真的打开网页（实测打开 example.com，标签页出现页面自己的标题「Example Domain」，地址栏为 `https://example.com/`）。同时新建对话页侧边区的功能开关改成所有版本默认开启，你仍可在配置里把它关掉。
- 为何：上一条日志里「草稿路径尚未实机验证」的那一步做了。真实应用里草稿的新建标签页一直没有浏览器栏，根因是浏览器侧有一段「这个会话还在不在对话列表里」的判断，草稿从来不在列表里，被判成不在后浏览器被挂起、一直没向桌面端注册；会话里对话一定在列表里，所以以前没暴露。另外这个开关原先在打包出来的版本里默认是关的，你装上更新也看不到这个功能，你选了改成所有版本默认开。
- 现状：修复只改了一处条件，两条回归测试已加：注册输入的解析表测试，以及「草稿的新建标签页里一定有地址栏」的组件测试；后者在去掉修复后会失败、恢复后通过（变异检查）。浏览器与草稿的组件测试 117 项全过，两个包类型检查无错误，变更检查 0 个问题。网页内容区由独立的原生视图绘制，页面截图抓不到，所以「网页已画出」是靠标题和地址判断，没有网页画面的截图。草稿区域的挂载夹具是网页平台、没有原生窗格，浏览器插件在那里一开头就返回，所以草稿浏览器的测试放在浏览器面板夹具里，没放进草稿区域那份测试。
- 下一步：你验收 T12。之后依次做 T13（终端）、T14（提升为对话时标签带过去）、T15（免安装版实机走查录像）。T15 里「开关关闭」那一步要改用配置 `experimental.draft_side_region: false`，因为现在默认是开的。
- 提醒：这个检出里有另一个会话的改动（删除「上下文」内置插件、内置技能 `extend` 等），不是这条线的，提交时只按文件挑了自己的，没带进去。
- 涉及：`packages/schema/src/config/flag.ts`、`experimental.ts`，`packages/core/src/flag/resolve.ts` 及其测试，`packages/client` 生成的类型，`packages/gui-plugins/src/browser/model.ts`、`connection.test.ts`、`panel.fixture.tsx`，`packages/app/component-tests/browser-pane-restore.spec.ts`，`.tasks/T12.md`、`.tasks/index.md`。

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
