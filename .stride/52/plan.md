# 连接三点菜单（#52）交接单

## 用户口径
管理已添加的提供商弹窗：每条连接后加三点；点击可编辑/删除；编辑跳已有编辑连接页。

## 落点
packages/app/src/providers/models/select-dialog.tsx manageProviders 视图（约 663）。

## 需求
1. 行尾三点 IconButton（outline-dots）。
2. Menu：编辑（复用现有编辑连接页入口）/删除（现有确认范式）。
3. 单选切换连接行为与提示保留；三点不触发单选。
4. i18n 复用/只加英文源；浮层/焦点/:has() 规范。

## 检查
- select-dialog keeper 扩展：三点/菜单/编辑跳转/删除确认/单选不变；修复前失败。
- 所改包 typecheck＋lint:changed main。
- 录屏挂任务台。

## 执行
- 子代理（#52 会话），worktree .worktrees/task-52，分支 opencode/task-52-conn-more-9520。