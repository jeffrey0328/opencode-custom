# 侧栏项目收起改造（#47）交接单

## 用户口径（原话）
- 「点项目标签，标签下的所有都被收起来，再次点，原来展开的项目还是展开的，收起来的项目还是收起来的，每个项目需要单独的展开和收起来，同时也需要能把整个标签收起来」
- 指着项目行尾部小箭头：「这里不需要这个」

## 需求
1. 去项目分组头部尾部 phone-chevron-down/up 箭头；folder 开/合图标作状态指示；aria-expanded 保留。pinned/status 头部箭头不动。
2. 收起即隐藏其下所有会话行（改 collapsedVisible 例外逻辑）；需处理会话在 status 分组仍独立可见。
3. 「项目」标题行加整段一键收起开关（参照 pinned conversation-heading-toggle 范式）；独立键，不清 per-project prefs.collapsed；再展开恢复各项目原状态；搜索态参照 searchCollapsed。
4. 点标签切换、prefs 持久化保留现有。

## 文件
- packages/app/src/shell/conversation-sidebar.tsx、conversations.css
- 测试：扩展现有 sidebar e2e keeper / 组件测试（修复前须失败）

## 检查
- packages/app typecheck＋相关测试＋bun run lint:changed
- 分支 opencode/task-47-sidebar-collapse-9520，只提交不合并

## 执行
- deepseek 子代理 ses_d806ba38effenCMYr80LrlU9Kq，worktree .worktrees/task-47