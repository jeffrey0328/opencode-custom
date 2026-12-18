# 交接单 #56 技能加载接受开放标准可选字段

## 执行者规则

- 只按本交接单的步骤做，只改「路径」里列出的文件。
- 遇到本单没定的选择（路径、命名、行为取舍）：停下并报告，不要自己决定，不要绕过。
- 不要改 `checks.json`。检查不过就改实现；检查本身有错就如实报告。
- 不提交、不推送、不升版本号、不改 `DEVLOG.md`（这些由主对话做）。
- 你的工作目录是 `E:\Git_Clone\opencode-custom\.worktrees\task-56`（分支 `opencode/task-56-skill-standard-c2d3`）。所有文件操作用这个目录下的绝对路径；shell 命令必须把 workdir 设成这个目录里的相应位置。不要碰 `E:\Git_Clone\opencode-custom` 主检出，也不要切分支。
- 完成后用简短中文汇报：做了什么、验证命令的输出、没做的事。

## 目标

让技能加载规则和主流 agent（Claude Code、Codex、开放标准 agentskills.io）一致：技能只认「文件夹/SKILL.md」；没有 `description` 的技能不进列表；关闭模型自动调用以标准的 `disable-model-invocation` 为准，旧的 `metadata.opencode/autoinvoke` 只作兜底；`license`、`compatibility`、`metadata`、`allowed-tools` 等可选字段，以及文件夹里的 README、DEVLOG 等多余文件，都不影响加载。`allowed-tools` 只接受，不生效。

## 依据（已定，不得更改）

- 用户 2026-12-18 拍板：只认文件夹/SKILL.md；缺 description 就不列入；以 disable-model-invocation 为准；旧的 autoinvoke 字段保留为兜底（标准字段优先）；缺 name 仍用文件夹名顶上（不收紧）；allowed-tools 不生效。
- 现状（已读过代码）：
  - `packages/core/src/config/plugin/skill-scan.ts` 的 `scan`：在根目录（depth 0）还会收集顶层单个 `.md` 文件当技能；找到 `SKILL.md` 就不再往下扫（所以 README 等不影响）。
  - `packages/core/src/config/plugin/skill-file.ts` 的 `parse`：description 可缺；`id` 的第一个分支处理顶层单文件；autoinvoke 由 `metadata["opencode/autoinvoke"]` 优先、`disable-model-invocation` 兜底。
  - 调用者：`packages/core/src/config/plugin/skill.ts`（两处，已处理 `Skipped`）、`packages/core/src/plugin/provider/opencode.ts`（解析远程技能包的 `SKILL.md`，解析失败已按「无效 SKILL.md」报错）。

## 路径

| 动作 | 路径（相对工作目录） |
|------|------|
| 修改 | `packages/core/src/config/plugin/skill-scan.ts`（去掉顶层单个 .md 的收集，只留 `SKILL.md`） |
| 修改 | `packages/core/src/config/plugin/skill-file.ts`（缺 description 则 Skipped，新增原因 `"description"`；`id` 只取 `SKILL.md` 所在文件夹名；autoinvoke 改为标准字段优先） |
| 修改 | `packages/core/test/config/skill.test.ts`、`packages/core/test/config/markdown.test.ts`（更新被新规则改变的旧用例，并新增下面的用例） |
| 修改 | `packages/core/src/plugin/skill/extend.md`（Skill 一节：说明只认「文件夹/SKILL.md」、description 必填、关闭自动调用用 `disable-model-invocation`，旧 `metadata.opencode/autoinvoke` 仍作兜底） |
| 修改 | `services/site/src/docs/content/skills.mdx`（只改英文原版，同样的说明；其他语言目录不动） |

## 步骤

1. 改 `skill-scan.ts`：删掉 `if (item.depth === 0) files.push(...顶层 .md ...)` 这一段。注意 `SKILL.md` 的发现、深度限制、忽略目录保持不变。
2. 改 `skill-file.ts`：
   - `ParseResult` 增加 `{ _tag: "Skipped"; reason: "description" }`；`frontmatter.description` 缺失、不是字符串或去掉空白后为空时返回它。
   - `id` 直接取 `path.basename(path.dirname(filepath))`（不再有顶层单文件分支）。
   - autoinvoke：`disable-model-invocation` 能解析成布尔值时，`autoinvoke = !那个值`；否则退回 `metadata["opencode/autoinvoke"]`；都没有则不设置。
   - `name` 仍为 `frontmatter.name ?? id`，不要收紧。
3. 先跑一遍现有测试，看哪些旧用例因新规则失败，把它们改成新行为（不是删掉）：`cd packages/core && bun test test/config/skill.test.ts test/config/markdown.test.ts`。
4. 新增用例（`describe` 或 `it` 的名字必须包含下面给定的片段，检查脚本按名字过滤）：
   - 名字含 `open standard skills: folder only`：skills 目录顶层放一个带 name 和 description 的单个 `.md` 文件，加一个 `文件夹/SKILL.md`；只有文件夹那一个出现在列表。
   - 名字含 `open standard skills: requires description`：一个只有 name 没有 description 的 `SKILL.md` 不出现；一个只写 name 和 description 的标准技能照常出现，id 为文件夹名。
   - 名字含 `open standard skills: autoinvoke precedence`：同时写 `disable-model-invocation: true` 和 `metadata: { "opencode/autoinvoke": "true" }` 时 autoinvoke 为 false；只写旧字段时旧字段生效；只写标准字段为 true 时 autoinvoke 为 false。
   - 名字含 `open standard skills: optional fields and extra files`：`SKILL.md` 带 `license`、`compatibility`、`metadata`（字符串键值）、`allowed-tools`（空格分隔字符串），并且文件夹里有 `README.md`、`DEVLOG.md`、`scripts/x.sh`；技能出现在列表，README 和 DEVLOG 不单独成为技能。
   用真实实现跑，不要 mock、不要复制被测逻辑（参照 `packages/core/test/config/skill.test.ts` 已有的写法和夹具）。
5. 改 `extend.md` 和 `skills.mdx`（英文，几句话，不复制字段表）。
6. 从 `packages/core` 目录依次运行：`bun test test/config/skill.test.ts test/config/markdown.test.ts test/plugin/skill.test.ts`、`bun typecheck`。有失败就修；不要为了通过而删用例。

## 限制

- 不加新依赖；不改别的包；不动其他语言的文档；不改 `skill.ts`（调用者已能处理 `Skipped`）；不改 `.stride/` 里的文件。
- 不要改 `packages/core/src/plugin/provider/opencode.ts`；如果它因为新的 `"description"` 原因而类型报错，停下报告。

## 验证

```
python C:\Users\duanjiahao\.stride\stride-plugin\skills\stride-toolbox\scripts\run_checks.py .stride/56
```

`checks.json` 里每个检查对应哪条验收标准看它的 `criteria` 字段。没有被任何检查覆盖的标准留给主对话，不要自己勾。

## 收尾

- 全部检查通过后，用中文汇报即可。不要碰任务台、不提交、不合并。
- 同一问题改两轮还不过：不要继续，汇报做了什么、哪个检查失败、卡在哪个未决问题，交回主对话。
