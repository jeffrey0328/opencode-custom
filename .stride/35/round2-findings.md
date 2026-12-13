# 第二轮实测发现（新包 preview-final，2.4.9）

## F1 打包版「启动画面不揭示」——后证实为窗口遮挡测量污染（见 F3），稳健性修复保留
- 当时现象：隔离启动后窗口停在半透明银灰磨砂启动画面，UIA 仅窗口控件；旧候选包同流程可揭示。
- 复现：`python -X utf8 -c "from preview import *; start_isolated(checked_build(), ROOT/'probe-x.json', 'bean35-x-')"`（.stride/35 下，默认 slot preview-final）；或手工 Popen EXE + clean_environment。
- 证据：`preview-final/probe3/look.png`（纯磨砂）、`preview-final/probe2/look.png`（磨砂透出背后窗口）、`preview-final/probe6/`（ELECTRON_ENABLE_LOGGING 无输出）、probe2 采样 5–60 秒控件数恒为 4。
- 排除：进程存活（探针 90 秒存活）；非渲染崩溃（无 Crashpad dump、main.log 无 quit）；root 元素存在于构建产物 index.html。
- 门控分析：startup/machine.ts reveal 需 routePreloaded+onboardingDone+tabsReady+drawing done；splash 有 1.5s drawing 兜底；怀疑 route 预加载动态 import 在 prod chunk 初始化抛错被静默吞掉，或 tabs/infoReady 不就绪；打包渠道禁用 CDP（diagnostics/options.ts debugBuild 门控），控制台不可得。
- 处置：修复子对话已落地结构性修复（入口阶段状态机 entry-machine.ts 30s 计时＋失败保留 splash 并弹已本地化恢复对话框＋原因写日志；electron.vite 拆 splash/app 双分组，首屏不再静态依赖 3.4MB 应用 chunk；新增 WindowReportStartupFailure IPC 与 recovery-machine startup-failed 事件；entry-machine.test.ts 5 例＋recovery 增例，62 pass；check 37/37、lint:changed 0）。新构建 preview-diag 隔离启动 3 次均 1.5–1.6s 揭示（reveal.json/reveal.png/first-paint.png）。原始抛错语句未复现（7 次干净启动含旧包均揭示），故按「永久不可见」结构缺陷修复而非单点修；独立 verify.py 复跑中。
- 连带：verify.py 首启录像已成功（323 帧/12 秒/1286×852，区域抓取修复后），但双卡点击因界面未揭示失败；待 F1 修复后复跑。

## F2 首页草稿输入框缺智能体/模型选择（对照差异，修复中）
- 现象：新包首页输入框底行只有加号/语音/发送；第四稿首页底行含智能体与模型（带档位后缀）。对话页输入框正常。
- 证据：`preview-diag/round2/r2-home.png` vs `preview-candidate/inspection-1214a/ref-home.png`。
- 处置：工作区代理核实首页与对话页共用同一 composer；缺行仅发生在「空目录首页草稿」路径。修复落地规则：服务器完全无项目→带输入框首页草稿（chip=新建项目）；服务器有项目但客户端未使用→保持既有「先选项目」landing（home.spec 隐私契约，早前任务已验收）；选定项目后首页草稿带真实目录，智能体/模型/档位行正常。新增 new-session e2e 断言首页草稿可见 Choose agent 与 composer-model；80/80 通过。
- 主对话决定：不覆盖既有隐私契约；第四稿首页对照在「已选项目」状态进行（与原型 mock 恒有已用项目同状态），首启未选项目时的选择落地页属已验收行为，在 result.md 注明。

## 第二轮已关闭项（preview-diag 实测）
- D1 首页输入区/最近对话：已具备（r2-home.png）。
- D2 拓展崩溃：首页/对话页点拓展均弹出菜单不再崩溃（r2-ext-home/r2-ext-chat；演练环境无已启用拓展页，菜单显示空态，属数据差异）。
- D3 首页分栏图标：已常驻右上（r2-home.png）；整页覆盖只占主区+右、左栏可用、返回/并排入口在位（r2-overlay.png）。
- D5/D8 添加提供商与自定义表单：预设列表全量字母序（302.AI/50X/Abacus…，r2-add.png）；自定义含协议四选/接口地址/密钥/模型行/获取模型（r2-custom.png）。
- 双卡三顺序：verify.py 真实窗口点击全过；首启录像 345 帧/12 秒。
- 根 check 37/37、lint:changed 0/79。

## F3 「启动卡死」实为测量污染（已澄清），首页空目录丢模型行为产品缺陷（已修）
- 澄清：preview-deliver 与早前 preview-final 探针的「永久 splash」是旧隔离窗口（preview-diag 演练窗，同位置 120,80/1286×852 未关）遮挡新窗→Chromium 冻结被遮页面→计时器/UIA 停摆。把窗口移开立即恢复 30 个控件。非产物缺陷。
- 方法论修复：ui_click.main_window 读取前将目标窗置顶（不抢焦点）防遮挡冻结；每轮实测前清理其余隔离实例（日常应用 pid 33644 树全程保留未碰）。
- 真实产品缺陷：零项目首页草稿 open("") 空目录导致智能体/模型行缺失；现改为项目列表已加载且为空时取服务器自身目录开草稿（New project 胶囊＋Build＋模型/档位），新增 home.spec keeper（旧实现必失败）。82/82 e2e 通过。
- 稳健性保留：路由预加载 rejection 不再静默（startup.failed→恢复对话框＋日志＋console.error），启动机各阶段超时写 warn；preload.test.ts 覆盖。entry-machine/双 chunk 拆分保留（首屏不依赖应用图）。
- 教训：打包隔离启动复验必须先排除窗口遮挡；「e2e 全过」与「打包可用」之间还隔着测量环境。

## 采集脚本修复（本任务工具，非产品）
- record-startup.py 原 gfxcapture 在本机会话挂起（0 字节、无帧、硬超时内不退出）；改为置顶目标窗口＋gdigrab 客户区区域抓取＋硬超时 kill；已验证 4 秒出片、12 秒 323 帧。
- 本机缺 bunx 入口：临时 shim（Temp/opencode/bin/bunx.cmd → bun x），不改仓库；lint:changed 与构建均依赖它。