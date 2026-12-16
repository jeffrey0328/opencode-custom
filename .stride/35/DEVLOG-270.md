# 黑豆 2.7.0 开发日志（任务 35）

基线：main `c2ba6766`（2.6.0 已发布）。本批八路改动全部落地于工作区并随本日志提交；版本统一 2.7.0（35 个包文件 lockstep）。

## 八路改动与证据
1. 订阅重登＋失败前置提示（应用层）：`packages/app/src/settings/providers/custom-form*.ts*`、`connection-takeover.ts`、`relogin-dialog.tsx`；获取失败不再开模型窗口、单独 toast 按原因提示；订阅认证失败给「重新登录」，新凭据接管原连接（名称/模型/参数/地址保留）。证据 `.stride/35/connection-relogin/`、录像 `.stride/35/黑豆-261-订阅重新登录.mp4`。
2. 订阅服务端根因：`packages/server/src/handlers/model.ts` oauth 凭据经 Integration.connection.resolve（含 refresh）取令牌做 discover/verify；刷新失败才 authentication；地址绑定仅约束 key。keeper `packages/server/test/model.test.ts`；页面 keeper「订阅直接获取成功」。
3. 侧边工具栏整行移除：`packages/app/src/runtime/plugin/workspace.tsx`、`side-region.tsx`、`packages/ui/src/navigation/menu/menu.tsx`（子菜单键盘焦点修复）；切换/整页打开进标签右键菜单；`hideSideToolbar` 删除。证据 `.stride/35/side-toolbar-removed/`、录像 `.stride/35/黑豆-261-侧边工具栏移除.mp4`。
4. 项目菜单：`new-session/view.tsx` MenuScroll 限高、添加入口固定滚动区外；`shell/conversations.ts` 导出 closed() 单一来源；`new-session/project/controller.ts`、`workspaces/selection/dialog.tsx` 过滤已关闭。keeper `new-session.spec.ts` 两条；证据 `.stride/35/project-picker-scroll/`、录像 `.stride/35/黑豆-261-项目菜单滚动.mp4`（英文 UI，关闭镜头待试用包补拍）。
5. 侧边栏：`shell/conversation-sidebar.tsx` 限条 5＋查看更多/收起、进行中/待确认/已完成三状态组（双入口、失败归待确认、置顶进组、空组隐藏）、全部可折叠持久化。keeper 四条＋既有用例定位收进项目节；证据 `.stride/35/sidebar-status-groups/`、录像 `.stride/35/黑豆-270-侧边栏状态组.mp4`。
6. 问题卡单题忽略：协议 `Form.Reply.ignored`/`Form.State.answered.ignored`（schema/core/server/client 已 regenerate）；`question-machine/controller`、两变体 dock、时间线回执区分部分忽略/整卡中断；紧凑档不缩字号（14px/20px）。证据 `.stride/35/question-card-compact/`（前后几何）、`.stride/35/question-per-ignore/`、录像 `.stride/35/黑豆-270-问题卡单题忽略.mp4`。
7. 配对自动注册：`services/relay`（POST /hub/enroll、限流/单 IP 上限/转发配额、RELAY_OPEN_ENROLL 开关、devices/revoke CLI）、`gui-plugins/src/pairing`（零手填、五原因文案、吊销事件）。中继 16 例、插件 50 例、组件 7 例×2；证据 `.stride/35/pairing-auto-enroll/`、录像 `.stride/35/黑豆-270-配对自动注册.mp4`。
8. 回调卡：session-ui 投影把合成 background-result 解析为回调行（一次解析 memo），对话内嵌卡按来源列条目、收到展开、堆叠限高、点击弹窗看全文（可切换上下条）、收起留折叠行；模型协议未动。证据 `.stride/35/callback-card-prototype/` 四张、`.stride/35/callback-card-inline/`、录像 `.stride/35/黑豆-270-回调卡.mp4`。
9. 任务列表内置：`session/composer/todos.ts` 跨轮常驻；`core/src/tool/todowrite.txt`＋`tool/plugin/todo.ts` TSDoc＋docs 同步内置规则；keeper 迁移＋新增；录像 `.stride/35/黑豆-270-任务列表跨轮保留.mp4`。

## 已验证
- 根 `bun run check` 37/37；`lint:changed HEAD` 72 文件 0 诊断。
- 各流自跑：server model 9/9＋相关 14/14；bean-providers 26/26；问题卡 core/schema/machine/test-browser/组件/两 keeper；配对中继 16、插件 50、组件 7×2；侧边栏 6；任务列表 5；项目菜单 2；侧栏 side-panels 15/15＋plugin- 54/54。
- 统一回归（暂停前）：batch A 六套件与三文件复跑、batch B part1（tabs＋desktop-devices）结果见交接文档「回归矩阵」节（以收尾回报为准）。

## 决策记录
- 版本 2.7.0（含协议 ignored 字段与 relay 新端点，minor）。
- 配对：开放自助注册＋env 可关闭；接受陌生人开隔离端点的资源滥用风险，靠限流/上限/配额/吊销止损。
- 回调卡形态：对话内嵌工具卡（非浮层、非用户气泡），点击弹窗看全文。
- 问题卡：单题忽略按题回传；整卡中断语义保留。
- 任务列表：整份常驻含已完成、全完成保留、新任务整份重建；内置工具契约。
- 侧边栏：限条 5、失败归待确认、置顶进状态组、空组隐藏、全折叠。
- 本机配对已用服务端 enroll 解阻（device.key 已写）；中继状态目录通行位与属主已修复（/var/lib/private 0711、oc-relay 属主），部署升级须保留。

## 未完成（见交接文档）
统一回归剩余批次与单测/组件测冷扫描、陈旧断言剩余处置、中继部署（需用户批准重启）、免安装试用包重打与干净副本验收（含补拍关闭项目镜头）、ship 2.7.0（说明稿 `.stride/35/release-notes-270.md`）。