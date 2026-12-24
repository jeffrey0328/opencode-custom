# #109 handoff

Same branch and working tree as #107; do it after #107, keep the changes separable.

## Change

The model must know that it is BlackBean's agent, and that "the current agent" / "this app" means BlackBean. Compatibility ids, paths, config names, skill ids (`opencode`, `extend`), tool namespace names, MCP client names, user agents and the product UI copy stay as they are.

1. `packages/core/src/session/runner/prompt/system.txt`, first line, exactly:
   `You are the AI agent of BlackBean (黑豆), a coding agent app. When the user says "the current agent", "this agent" or "this app", they mean BlackBean. BlackBean is built on OpenCode and stays compatible with its configuration, plugins and documentation; do not call yourself or the app OpenCode. Help the user accomplish their goals using the tools you have available.`
2. `packages/core/src/plugin/provider/claude-agent/language-model/system-prompt.ts`: the appended runtime info, exactly:
   `<runtime_info>You are the agent of BlackBean (黑豆), running through the Claude Code harness. When the user says "the current agent", "this agent" or "this app", they mean BlackBean, not Claude Code and not OpenCode. BlackBean is built on OpenCode and stays compatible with it. Mention the harness only when asked.</runtime_info>`
   and the role heading `# Agent role (from BlackBean)`.
3. `packages/core/src/plugin/skill.ts`: the two built-in skill descriptions (`opencode`, `extend`) say the app is BlackBean, built on OpenCode, so questions about BlackBean or this app match them. Do not edit the skill bodies.
4. `packages/core/src/tool/plugin/opencode.ts`: the namespace description says "Tools for managing BlackBean itself, ...".
5. `packages/app/src/voice/spec.ts`: "You are BlackBean's voice assistant, ..." (rest unchanged).
6. `packages/cli/script/build-node.ts` checks the system prompt's text as a marker; update the marker to the new first words. Search for other tests or scripts that assert any replaced string and update them.

## Checks

`bun test` for the affected core tests (skill, system prompt, claude-agent) from `packages/core`, `bun test test/gui-skill-modules.test.ts` from `packages/plugin` if it touches the skill, `bun run check`, `bun run lint`, `bun run lint:changed HEAD^1`. Add a test only if an existing one already asserts the prompt text. No version bump.
