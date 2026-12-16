# 侧边栏 2.7.1 补丁（#43）交接单

## 目标（四处缺陷，随 2.7.1 发布）
1. 「已完成」状态组只留**未读完成**：点开/读过的对话退出该组。根因：`conversation-sidebar.tsx` statusGroups 把 `else`（含已读/空闲 "ready"）全塞进 completed；改为仅 `value === "done"` 入组。
2. 项目分组可折叠。根因：`conversations.css` 的 `.conversation-project:not(:hover,:focus-within) > button:last-child { opacity: 0 }` 把项目标题按钮藏到 hover 才显示，点不到；删除该选择器（保留 .conversation-heading 的 hover-reveal 动作钮规则）。
3. 置顶/项目/状态三类标题统一置顶字体：`.conversation-heading` 为 12px/500/`--bean-group`；把 `.conversation-status > button` 与 `.conversation-project > .conversation-action` 改成同度量；去掉状态标题前彩色圆点（删 statusKindDots 与 dot span）；项目 trigger 去掉 font-semibold。
4. 折叠 chevron 紧跟标题文字：去掉 pinned/status chevron 的 `ms-auto`；项目标题在名字后补 chevron。

## 改动文件
- packages/app/src/shell/conversation-sidebar.tsx
- packages/app/src/shell/conversations.css

## 检查
- packages/app 类型检查；改动文件 oxlint 零诊断。
- 侧边栏 keeper e2e（tabs.spec）＋状态组/折叠相关用例。
- 录屏：置顶/项目/状态标题统一、无彩点、chevron 跟文字、项目可折叠、已完成组读后退出。

## 发布
2.7.1 小版本：版本各包 lockstep 升 2.7.1；ship --notes-file（手写说明）。中继无需再动（2.7.0 已部署）。