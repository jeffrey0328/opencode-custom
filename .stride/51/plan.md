# 任务列表内置口径（#51）交接单

## 用户口径
1. 同一对话内已完成条目保留到「全部做完」且「用户有新输入」才清；未做完跨用户消息不丢完成项。
2. 开始做之前先把要做的加入任务列表（内置默认）。
3. 列表只写具体要做的事，不拆验收/跟踪/合并/汇报。
4. 无条数硬限制；面板超高滑动查看（保持现状）。
5. 每条单行不换行，超宽截断省略号，悬停显示全文（13px 截断行高规范）。

## 现状
- todos.ts sessionTodos：取最新 completed todowrite，跨用户消息保留直到新列表替换；boundary 参数现有用法。
- todo-pill.tsx：MenuScroll max-h-232px 滑动＋自动滚 in_progress 进视野。
- 内置指引落点：todowrite 工具描述／系统提示／内置技能（找现有出处）。

## 改法
- 保留/清除时机按口径改 sessionTodos（按消息 memo 范式，不整表重读）。
- 内置指引加「做前先列计划」「只列具体事项」。
- 面板滑动保持。

## 检查
- todos.ts 单测（保留/清除时机，修复前失败）；内置指引相应测试；pill keeper 如有扩展。
- 所改包 typecheck＋lint:changed main。
- 录屏挂任务台。

## 执行
- 子代理 ses_d7e809b79ffeyp1beUzVHgCZ6I，worktree .worktrees/task-51，分支 opencode/task-51-todo-retention-9520。