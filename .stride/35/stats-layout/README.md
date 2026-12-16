# 统计拓展布局副本

`stats-layout.patch` 相对于统计拓展源码根目录，包含侧栏和整页的布局改动，不包含依赖或构建产物。

## 重建

1. 将原拓展的 `src`、`package.json`、`vite.config.ts` 复制到独立目录。
2. 在副本根目录执行 `git apply stats-layout.patch`（补丁文件需从本目录复制或指定相对路径）。
3. 只读复用原拓展的 `node_modules`，在副本运行 `bun run test` 和 `bun run build`。
4. 交付副本的 `package.json` 与 `dist/gui-experimental.cjs`，不要覆盖原拓展。

新版宿主需提供 `ctx.ui.Page`、`Section`、`Card`、`List` 和 `Select`。构建和原有测试不证明宿主中的实际布局或交互；这些仍需与新版宿主联合验证。
