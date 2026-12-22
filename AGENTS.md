- When a conversation starts in this repository, sync this checkout per jeffrey-agent-workflow-skill § Start of conversation before using these rules.
- `.stride/` (Stride task folders and evidence) is tracked in Git. Do not add it to `.gitignore`. The older `.tasks/` folder is history and is not read by Stride.
- This fork's trunk is `main` on remote `origin`. Push this fork to `origin`. Git, pull requests and merges for work that stays in this fork follow jeffrey-agent-workflow-skill § Git workflow.
- Merge a pull request once the local checks pass (`bun run check`, `bun run lint:changed` for GUI packages, and the tests of the area you changed). Do not wait for GitHub CI: on this fork `check-standards` and `check-compliance` always fail because they read a `dev` branch it does not have, and `unit (linux)` stays pending.
- After changing the public Protocol or Server `HttpApi`, run `bun run generate` from `packages/client`. Do not edit generated client files directly.
- Keep runtime dependencies directed from Schema to Core and Protocol, then from Core and Protocol to Server. Client runtime code may depend on Schema and Protocol but never Core or Server; `sdk` composes Client, Core, and Server.
- This repository does not use Changesets. Do not add `.changeset` files; follow the existing release workflow instead.
- Upstream ([anomalyco/opencode](https://github.com/anomalyco/opencode)) has default branch `dev`. This checkout has no upstream remote configured; add one before comparing with upstream, and diff against its `dev` only for that purpose.
- Whenever updating this file, verify its existing guidance and links against current source, scripts, and workflows. Flag obsolete guidance in the same review.

## Interface design

- Before changing the visible desktop or mobile interface, read [DESIGN.md](DESIGN.md) and use its reference surfaces and visual review checks.

## UI change recordings

- After any change that affects what the user sees or does in the UI (`packages/app`, `packages/ui`, `packages/session-ui`, `packages/gui-plugins`, `packages/desktop`, TUI), record a short video of the changed flow and give the user its path before reporting the change done.
- The product's front end is this fork's own interface, not upstream OpenCode's; the backend stays OpenCode's. Design, change, verify and record every front-end change on that interface.
  - **Desktop** (all desktop flows, including settings, providers, model picker and conversation views): record from the isolated unpacked desktop app (`packages/desktop`) using desktop window capture, keeping it isolated from the user's installed app and data. The fork's layout is on only on Windows desktop (`conversationSidebarAvailable` in `packages/app/src/settings/model.tsx`), so the web dev app, Lab and mocked browser runs show upstream's layout and are not acceptance material.
  - **Phone**: record the phone web build at a phone viewport.
- Show the start state, the action, and the result.

## Desktop updates

- To publish, run `bun run ship` from `packages/desktop` (Windows x64), after the work is committed, merged and pushed. It publishes to the update site, which keeps only the latest package, and to GitHub releases, which keep every version. It reads both back and cleans up after the build. The installed app picks the build up through its existing updater.
- The build inside it makes a same-version `latest`-channel CLI, packs the desktop, then launches the unpacked app in an isolated home until its own background service answers. Do not skip those steps or set `OPENCODE_CHANNEL=prod` for this feed.
- Keep packaging and unpacked-app testing isolated from the user's installed app, running background service, sign-in state, and conversation data. If an operation may affect any of them and cannot be isolated, explain the expected impact and wait for the user's explicit approval before proceeding.
- Do not ask the user to restart the live desktop app or background service in order to pick up workspace code.
- Publishing only makes the update available. The user initiates installation by clicking the update action in the installed app.

## Version bumps

- The shipped version is exactly the `version` in `packages/desktop/package.json`, digits only (`2.4.5`, never `-local.*` or any suffix). It is the GitHub release tag (`v2.4.5`), the installer version and the update feed version. `bun run ship` refuses to run when it is not higher than the version the update site serves, so the version must move before every ship. (`bun run publish:local` dev builds still add a `-local.<stamp>` suffix; they are never shipped.)
- Every user-visible change that will be shipped bumps the version in the same commit (or the last commit of its PR), before `bun run ship`. Docs-, test- and refactor-only changes that are not shipped do not bump.
- Bump with `bun run bump patch|minor|<x.y.z>` from the repository root: it moves the root `package.json` and every `package.json` under `packages/`, `sdks/` and `services/` (including `packages/plugins/*` and `packages/data/*`) to the same new value, syncs `bun.lock` and reads every file back. They move in lockstep; do not edit them by hand, and do not leave any at the old version.
- Patch (`2.4.4` → `2.4.5`) for fixes and small features. Minor (`2.4.x` → `2.5.0`) for a new feature area or a change to the public Protocol, SDK or plugin API. Major only when the user says so.
- A version that was shipped is never reused. If the version was already bumped by an unshipped commit, do not bump it again. `bun run bump` refuses when the current version is not the latest non-draft release of `origin`.
- Before `bun run ship`, check that `packages/desktop/package.json` is higher than the latest release (`gh release list`). If it is not, bump first and say so.
- Do not create `.changeset` files or git tags by hand for this; `ship` creates the release tag.
- Every release needs hand-written notes. Before shipping, write a short Markdown file (outside the repo, for example in the temp directory) listing what changed for the user since the last release, in the user's language, grouped under new features and fixes, one line each. Do not paste commit titles or write "Local release". Ship with `bun run ship --notes-file <path>`; it refuses to run without notes and uses them for the GitHub release.

## Live TUI Testing

- Run `bun run dev:live` from a development worktree to test its TUI against the currently elected `opencode` background server and live sessions.
- Pass a directory after the script when needed, for example `bun run dev:live /path/to/project`.
- The script discovers the server with `opencode service status`, injects its private local credential from `opencode service get password`, and uses the `dev` TUI storage channel so tabs and other client-local state match the installed client.
- Prefer `dev:live` over plain `bun run dev` for this workflow. An implicit managed-service connection may replace the live server when the worktree client version differs; explicit `--server` warns and continues without replacing it.

## Live Desktop Diagnostics

- When attaching Playwright to a running desktop app, use `chromium.connectOverCDP(endpoint, { noDefaults: true })`.
- Without `noDefaults`, Playwright applies light-mode media emulation during attachment. An app following the system theme then flashes light until the connection closes. The option also preserves the existing focus and other media preferences.
- Do not emulate a color scheme or reduced-motion preference on the user's live window unless explicitly requested; use an isolated test context for those scenarios.

## TUI Stories

- When a user asks for a TUI story, add a fixture-driven story under `packages/tui/src/feature-plugins/system/storybook` and register it in `index.tsx`.
- Render the real production component rather than a visual copy. Keep submissions and other side effects local to the story so it is safe to explore repeatedly.
- Expose the meaningful state dimensions through story keybindings and list them in `StoryFooter`; include a reset command when combinations can leave the fixture in a confusing state.
- Run a specific story with `OPENCODE_STORY=<story-id> bun run dev:live` from the development worktree, and exercise narrow and wide terminal sizes when layout is relevant.

## TUI Theme Tokens

- Choose theme tokens by semantic role, not by their current color. Do not use raw `theme.hue` values or borrow an unrelated semantic token to achieve a preferred appearance.
- Use `text.feedback` and `background.feedback` only for outcome or status feedback such as errors, warnings, success messages, and informational messages. Use `formfield` states for form-control text, ordinals, and selection markers, and `action` states for actions.
- If the theme does not expose a token for the required semantic role, extend the theme schema, defaults, resolution, and types with that role before using it in a component. Do not repurpose the nearest-looking existing token.
- When changing the public theme token surface, verify the built-in light and dark defaults and the custom-theme fallback path in addition to the affected TUI component.

## Branch Names

Work that stays in this fork follows jeffrey-agent-workflow-skill § Git workflow. The rule below applies when preparing a patch intended for upstream.

Use a short branch name of at most three words, separated by hyphens. Do not use slashes or type prefixes such as `feat/` or `fix/`.

Examples: `session-recovery`, `fix-scroll-state`, `regenerate-sdk`.

## Commits and PR Titles

Use conventional commit-style messages and PR titles: `type(scope): summary`.

Valid types are `feat`, `fix`, `docs`, `chore`, `refactor`, and `test`. Scopes are optional and must be a single `[a-zA-Z0-9-]+` package or area name (for example `core`, `opencode`, `tui`, `app`, `desktop`, `sdk`, or `plugin`). Do not use comma-separated or multi-package scopes such as `feat(app,desktop):` — pick the primary package or omit the scope.

Examples: `fix(tui): simplify thinking toggle styling`, `docs: update contributing guide`, `chore(sdk): regenerate types`.

## Pull Requests

- Before opening or updating a PR, load the `pull-request` skill in `.opencode/skills/pull-request`.
- Always use `.github/pull_request_template.md` verbatim, keeping all five required `###` headings (`### Issue for this PR`, `### Type of change`, `### What does this PR do?`, `### How did you verify your code works?`, `### Checklist`), checking at least one `Type of change` box and both `Checklist` boxes. Keep the write-up brief. `bun run pr-body --type fix|feat|refactor|docs --what "..." --verify "..." [--issue "Closes #n"]` prints a body that already holds every section. Land the branch with `jeffrey-agent-workflow-skill`'s `scripts/git_land.py` when it is checked out in the main checkout (pass the body to `--body`); from a separate worktree that script stops at switching to `main`, so push, run `gh pr create --repo jeffrey0328/opencode-custom --body-file <file>` and `gh pr merge <n> --repo jeffrey0328/opencode-custom --merge` by hand, then fast-forward the main checkout.
- `fix`, `chore`, and `test` PRs must reference an existing issue (`Closes #<number>` or `Fixes #<number>`) under `### Issue for this PR`; `feat`, `docs`, and `refactor` PRs are exempt.
- Keep each PR focused on one logical change. Split large or multi-feature diffs before opening; review automation closes oversized multi-feature PRs.
- For UI changes, include before/after screenshots or a short recording when practical.

## Style Guide

### General Principles

- Keep things in one function unless composable or reusable
- Validate unknown values once at the boundary that owns them. Pass typed values inward instead of repeating `typeof value === "object"` and property-existence checks. Do not defensively revalidate values already guaranteed by a schema, constructor, or internal type.
- Do not extract single-use helpers preemptively. Inline the logic at the call site unless the helper is reused, hides a genuinely complex boundary, or has a clear independent name that improves the caller.
- Before adding complexity for a speculative or vanishingly unlikely race or security edge case, explain the concrete failure mode, likelihood, and complexity cost to the user and get their buy-in. Do not silently expand scope for theoretical robustness.
- Avoid `try`/`catch` where possible
- Avoid using the `any` type
- Use Bun APIs when possible, like `Bun.file()`
- Rely on type inference when possible; avoid explicit type annotations or interfaces unless necessary for exports or clarity
- Prefer functional array methods (flatMap, filter, map) over for loops; use type guards on filter to maintain type inference downstream
- In `src/config`, follow the existing self-export pattern at the top of the file (for example `export * as ConfigAgent from "./agent.js"`) when adding a new config module.
- In Effect generators, bind services to named variables before calling methods. Do not use nested service yields such as `yield* (yield* Foo.Service).bar()`.

Reduce total variable count by inlining when a value is only used once.

```ts
// Good
const journal = await Bun.file(path.join(dir, "journal.json")).json()

// Bad
const journalPath = path.join(dir, "journal.json")
const journal = await Bun.file(journalPath).json()
```

### Destructuring

Avoid unnecessary destructuring. Use dot notation to preserve context.

```ts
// Good
obj.a
obj.b

// Bad
const { a, b } = obj
```

### Imports

- Never alias imports. Do not use `import { foo as bar } from "..."` or renamed imports like `resolve as pathResolve`.
- Never use type-position `import("...")` references such as `Schema.declare<import("@opencode/plugin/effect/plugin").Plugin["effect"]>`. Only when two imports genuinely collide on a name and no other option exists, an aliased type import (`import type { Plugin as PluginDefinition } from "..."`) is permitted as a last resort — still strongly preferred not to.
- Never use star imports. Do not use `import * as Foo from "..."` or `import type * as Foo from "..."`.
- If a namespace-style value is needed, import the module's own exported namespace by name, for example `import { Project } from "@opencode/core/project"`, then reference `Project.ID`.
- Prefer dynamic imports for heavy modules that are only needed in selected code paths, especially in startup-sensitive entrypoints. Destructure dynamic import bindings near the top of the narrowest scope that needs them so they read like normal imports. Avoid inline chains such as `await import("./module").then((mod) => mod.value())` or `(await import("./module")).value()`. Keep branch-specific imports inside the branch that needs them to preserve lazy loading.

### Variables

Prefer `const` over `let`. Use ternaries or early returns instead of reassignment.

```ts
// Good
const foo = condition ? 1 : 2

// Bad
let foo
if (condition) foo = 1
else foo = 2
```

### Control Flow

Avoid `else` statements. Prefer early returns.

```ts
// Good
function foo() {
  if (condition) return 1
  return 2
}

// Bad
function foo() {
  if (condition) return 1
  else return 2
}
```

### Complex Logic

When a function has several validation branches or supporting details, make the main function read as the happy path and move supporting details into small helpers below it.

```ts
// Good
export function loadThing(input: unknown) {
  const config = requireConfig(input)
  const metadata = readMetadata(input)
  return createThing({ config, metadata })
}

function requireConfig(input: unknown) {
  ...
}
```

- Keep helpers close to the code they support, below the main export when that improves readability.
- Do not over-abstract simple expressions into many single-use helpers; extract only when it names a real concept like `requireConfig` or `readMetadata`.
- Do not return `Effect` from helpers unless they actually perform effectful work. Synchronous parsing, validation, and option building should stay synchronous.
- Prefer Effect schema helpers such as `Schema.UnknownFromJsonString` and `Schema.decodeUnknownOption` over manual `JSON.parse` wrapped in `Effect.try` when parsing untrusted JSON strings.
- Add comments for non-obvious constraints and surprising behavior, not for obvious assignments or control flow.

### Schema Definitions (Drizzle)

Use snake_case for field names so column names don't need to be redefined as strings.

```ts
// Good
const table = sqliteTable("session", {
  id: text().primaryKey(),
  project_id: text().notNull(),
  created_at: integer().notNull(),
})

// Bad
const table = sqliteTable("session", {
  id: text("id").primaryKey(),
  projectID: text("project_id").notNull(),
  createdAt: integer("created_at").notNull(),
})
```

### Experimental API

- An experimental endpoint lives at `/api/experimental/<group>/...`, its OpenAPI identifier is `experimental.<group>.<method>`, and it lands in the SDK as `client.experimental.<group>.<method>`. Its description says "Experimental: may change without compatibility guarantees."
- `packages/protocol/test/experimental-identifiers.test.ts` enforces the path and identifier match in both directions; the SDK namespace follows from the path.
- An experimental field or parameter on a stable endpoint goes under an `experimental` key (`experimental.<name>`), the same way config does (`config.experimental.*`).
- New endpoints and new default behaviors start experimental.
- To graduate one, move the route out of `/api/experimental`, drop the `experimental.` prefix, and note it in `CHANGELOG.md`.
- Experimental HTTP routes change without aliases: rename or remove the route, then update the callers.
- A breaking move of shipped SDK or plugin API (including moving it under `experimental`) keeps the old path and type names as deprecated aliases of the new ones until the next minor, each marked `@deprecated` with the replacement and "Removed in the next minor". Generated SDK moves get them from the codegen (`compile(..., { aliases: true })` in `packages/client/script/generate.ts`), not by hand.
- Experimental plugin hooks are named `experimental.*` (`experimental.ws.handshake`).

### Feature Flags

- When you open a PR, decide whether the change needs a flag: new user-visible behavior, risky core changes, and anything not ready to release get one; fixes, refactors, docs and tests do not.
- Gate risky behavior, or behavior that lands over several PRs, with a key and a description in `packages/schema/src/config/flag.ts`, and read it with `Flag.enabled("<key>")` from `@opencode/core/flag`.
- Flags default to on in local and dev builds and off in releases, except `optInOnly` flags (such as `todo`), which require an explicit `OPENCODE_FLAGS=<key>` or `experimental.<key>: true` in every build.
- Say in the PR body which flag guards the change. The reserved switches `OPENCODE_FLAGS=all` and `experimental.all_flags: true` skip opt-in-only flags; use `all,-<key>` or `experimental.<key>: false` to opt out within the respective source.
- Ship a feature by deleting its flag and the checks that read it.

## Testing

- Avoid mocks as much as possible, you shouldn't be using globalThis.\* at all unless it's the only option.
- Test actual implementation, do not duplicate logic into tests
- Tests cannot run from repo root (guard: `do-not-run-tests-from-root`); run from package directories such as `packages/core`.
- Before writing or changing tests, read the matching skill in `.opencode/skills`: `unit-tests` (bun test), `tui-tests` (OpenTUI renderer tests), `app-e2e-tests` (Playwright in `packages/app/e2e`) or `component-tests` (Playwright on Lab pages, `packages/lab`). They cover what has made tests slow or flaky in CI.

## Checks

- Run `bun run check` from the repository root as the canonical full lint and type-check verification.
- When changing files in GUI packages (`packages/app`, `packages/desktop`, `packages/gui-plugins`, `packages/plugin/src/gui`, `packages/ui`, `packages/session-ui`), also run `bun run lint:changed`. `bun run check` does not run it, while CI's `typecheck` job runs `bun run lint:changed HEAD^1` and fails on warn-level `anti-slop` oxlint diagnostics.
- During focused iteration, run `bun typecheck` from the affected package directory (for example, `packages/core`). Never run `tsc` directly.
- Local `typecheck` scripts use `bun check`. CI and package publishing run `typecheck:tsc`, which uses the official TypeScript compiler (`@typescript/native`). When the two disagree, `tsc` is the source of truth; reproduce with `bun run typecheck:tsc` from the package directory.
- `bun check` aims to match TypeScript 7.1, not the `7.0.2` that `process.versions.typescript` reports (oven-sh/bun#46536). When `bun check` and `tsc` from the pinned `@typescript/native` report different errors, file a minimal, dependency-free repro at https://github.com/oven-sh/bun/issues, with the output of both. `bun check` writes no declaration files, so declaration-emit errors such as TS5088 or TS2883 are expected to appear only in `tsc`; do not report those.

## Plugin Loading

- Plugins load asynchronously. Server handlers never wait for them (`Plugin.awaitActivation`), never retry until something appears, and never turn slow plugins into a timeout or 503. This applies to reads and to actions such as `generate.*`, `rpc.call`, `vcs.init` and `websearch.query`.
- The server answers with what is loaded now: lists may be empty or partial on a cold Location, and an action whose model, provider or RPC hasn't loaded yet fails with not-found. That is expected, not a bug to fix on the server.
- Clients are responsible for making sure what they need is loaded before they call. Long-lived clients refresh on the matching `*.updated` event (`model.updated`, `agent.updated`, `skill.updated`, `integration.updated`, `plugin.updated`, ...). One-shot clients (CLI commands, ACP, SDK callers) wait on their side, for example by polling `plugin.list` or the entry they need. See `packages/cli/src/services/plugin-startup.ts`.
- Running the hooks that are registered and waiting for their result is fine (for example `hooks.trigger("session", "http.request", ...)`). What is not allowed is waiting for plugins to load first: if the plugin that adds a hook hasn't loaded yet, the call runs without that hook.

## Built-in Skills

- The built-in skills `opencode`, `report` and `extend` ship with the app. Each is one Markdown file in `packages/core/src/plugin/skill/`; `packages/core/src/plugin/skill.ts` registers its id, name and description. `extend` teaches an agent every way to extend OpenCode without changing the app: command, agent, skill, instruction, MCP, provider, formatter and theme files, and server, TUI, GUI and RPC plugins.
- On every change, decide whether `extend.md` (or the other built-in skill it concerns) still tells the truth, and update it in the same change when it does not. Check it when the change touches the plugin SDKs (`packages/plugin/src`, `src/tui`, `src/gui`) or the modules a GUI bundle may import (`packages/plugin/src/gui/modules.ts`), how plugins are discovered, listed, loaded or managed (`plugins` entries, `.opencode/plugins/`, `opencode plugin` commands), the config shape of commands, agents, skills, MCP servers, providers, formatters or themes, or a docs page under `services/site/src/docs/content/` that the skill links. Leave the skill alone when none of these apply.
- The docs are the source of truth. The skill picks the way and shows the smallest working form of each; it links the docs for fields and does not copy their reference tables. Every link must resolve to a page that exists.
- Before you write or edit a built-in skill, load `jeffrey-agent-check-skill` and follow its writing norms. Its companion files (README pair, DEVLOG, kind.txt, cross-reference, references/, examples/) do not apply: a built-in skill is a single Markdown file.
- After editing `extend.md`, or after changing `packages/plugin/src/gui/modules.ts`, run `bun test test/plugin/skill.test.ts` from `packages/core` and `bun test test/gui-skill-modules.test.ts` from `packages/plugin`. The first checks that the skill is registered. The second fails when the modules `extend.md` says a GUI bundle may import differ from `modules.ts`, in either direction. Build and type-check any code example you changed, the GUI one in a throwaway package, before you finish. The rest of the text is a review judgment, so name in the PR what you checked.

## Session Core

- Keep durable events minimal: record irreducible new facts and do not repeat state derivable by folding the ordered aggregate history. Enrich projections and read models with previous or derived state when consumers need self-contained views.
- Keep durable prompt admission separate from model execution. `Session.prompt(...)` publishes `session.inbox.enqueued`, whose projection inserts one durable `session_inbox` row, before scheduling advisory `SessionExecution.wake(sessionID)` unless `resume: false` requests admit-only behavior. Delivery publishes `session.inbox.delivered`; its projection consumes the inbox row and inserts the visible message in the same transaction. `session_inbox` stores only unconsumed work.
- Reusing a Session ID adopts the existing Session. Reusing a user or synthetic inbox item ID is idempotent when Session and type match: the first admission wins and the retried payload, metadata, and delivery mode are ignored, whether the item is still pending or already delivered (reconciled from the projected message without retained enqueue history). Cross-Session or cross-type reuse fails. Control items keep their operation-specific conflict behavior.
- Keep `SessionExecution` process-global and Session-ID based. Its local implementation owns the process-local Session coordinator and discovers placement through `SessionStore` plus `LocationServiceMap.get(session.location)` only when a drain starts; no layer should take a Session ID. Interruption targets the active process-local ownership chain for that Session; interruption of a known but idle or locally unowned Session is a no-op, while the public API rejects an unknown Session.
- Keep `SessionRunner`, model resolution, tool registry, permissions, and filesystem Location-scoped. Omitted `Location.workspaceID` means implicit-local placement; explicit workspace identity remains reserved for future placement semantics.
- Each step is one explicit `llm.stream` call that continues from reloaded history. Do not add an in-memory tool loop.
- Keep local Session drains process-local until clustering is implemented. `SessionRunCoordinator` joins explicit same-Session resumes, coalesces prompt wakeups, and allows different Sessions to run concurrently. A write-ahead execution claim marks a process-local busy period for restart recovery: terminal completion, failure, or user interruption releases it, while shutdown interruption and process death preserve it. Startup recovery resumes claimed Sessions with durable per-execution attempt accounting. Running subagent Jobs own recovery of the children they represent. The claim is a recovery marker, not clustered ownership, fencing, or an exactly-once guarantee.
- Keep delivery vocabulary explicit. Prompts steer by default. At safe step boundaries, steered compaction takes priority up to the first steered move control; other steers retain enqueue order. At an idle boundary, steers take priority; otherwise exactly one queued item delivers before the runner reevaluates continuation. Inbox items may be cancelled or changed between queue and steer before delivery. Promoting new user input resets the selected agent's step allowance; a batch of steers resets it once.
- One step is one logical LLM call; its durable record covers only the model-visible span. Do not write "provider turn", and do not use bare "turn" for a single call: "turn" is reserved for the future assistant-turn unit containing all steps from prompt promotion until the session would go idle.
- Keep event replay ownership separate from clustered Session execution ownership.

<!-- stride:auto-process -->
Development of this project is managed with Stride. Prefer the Stride MCP (plugin) for project/task progress, registering/replacing outputs, conclusions, and criterion media; CLI is optional/legacy for local `.stride` helpers. Each task has a folder `.stride/<board number>/` — the number shown on the project card; when numbers shift, sync renames the folders and rewrites stored path references. Put that task's notes, evidence, and other task files in its own folder. In conversation refer to a task by its board number and title (#N 任务名); the internal id is only for tool calls.

Record each deliverable via MCP `add_output_file` / `add_output_directory` (or legacy `task output add`). Keep only the current latest outputs: `clear_outputs` then add replacements — do not leave superseded outputs. Acceptance evidence (结论 / criterion media) may accumulate. Load `stride-workbench` from the Stride plugin and follow it: webpage/text/image/video use 查看 on the task page — do not paste filesystem paths as the primary deliverable in chat; installers/zips/packages may use path / 打开路径.

Write acceptance evidence as the conclusion only. Do not put the process in the task detail. The user asks about the process in the conversation. The description, criteria and conclusion carry concrete plain-language results the user can read without knowing the code or the scripts: what the task makes, what each criterion verifies, what was observed; a test/build/scan pass is written as what it proves about the product, not as a command name plus pass counts.

Attach `/stride-workbench` once on the first turn of a conversation. Later turns in that same conversation use the attached skill and do not attach it again.

A user-visible reply ends with exactly one Markdown open link (not a pair), never both a project link and a task link. Labels are Chinese. No 电脑/手机 dual labels.

A message about the project, or about general project progress, includes only:

[打开项目](https://stride.jeffrey-hub-private.com/projects/<project id>)

Desktop and phone share the same authenticated public HTTPS origin. Do not put the password in a link or message.

A message about a task, including submission, `awaiting_human`, and an acceptance reminder, includes only the task link. Do not also append the project link:

[打开任务](https://stride.jeffrey-hub-private.com/projects/<project id>?task=<board number>)

To work through this project's ready tasks one at a time, send `@stride-workbench 推进当前项目` in this conversation.
<!-- /stride:auto-process -->
