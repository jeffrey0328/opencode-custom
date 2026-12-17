# 收起/展开与弹出菜单滑动动画（#50）交接单

## 用户口径
- 无论哪里的收起和展开都要有朝收起/展开方向的滑动动画，不要瞬间显隐。
- 所有的弹出菜单也是：开/合朝触发方向滑动。

## 范围
A. 侧栏：置顶/状态分组/各项目/项目整段/查看更多。复用 .conversation-project-row grid 行高滑动范式推广成共享容器；aria/inert/焦点正确；reduce 无动画。
B. 所有 Menu/Popover 飞层：placement 感知共享动效原语（复用 ui 动效/panel-motion），开滑入/关滑出；退出动画期间保持 data-floating-overlay；reduce 无动画。
C. diff 过大拆两提交（侧栏／菜单），主会话按提交拆 PR。

## 检查
- e2e keeper 扩展：transition 存在（motion 允许 >0、reduce 0）、收合显隐、菜单开合动画；修复前失败。
- built 模式＋所改包 typecheck＋lint:changed main。
- 录屏挂任务台。

## 执行
- 子代理 ses_d7e86aaf1ffepWi091D2J7bscZ，worktree .worktrees/task-50，分支 opencode/task-50-collapse-motion-9520。