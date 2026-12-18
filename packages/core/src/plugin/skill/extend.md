<!--
  Built-in skill. Name and description are registered in code at
  packages/core/src/plugin/skill.ts. The body below becomes the skill's
  content.
-->

# Extend OpenCode

Use this skill to add to OpenCode without changing the app: no rebuild, no
release, no app update. Pick the lightest way that does the job. Most requests
need only a file or a config entry; write a plugin only when the feature needs
code.

Each way below shows the smallest working form. Before relying on a field,
fetch the linked page at <https://opencode.ai/docs/> and use it as the source of
truth. Answer for V2.

## Pick the way

| The user wants                                                        | Way                                 | Lives in                          |
| --------------------------------------------------------------------- | ----------------------------------- | --------------------------------- |
| A reusable prompt as a slash command                                  | [Command](#command)                 | `commands/<name>.md`              |
| A named assistant with its own prompt, model, permissions             | [Agent](#agent)                     | `agents/<name>.md`                |
| Instructions the agent loads only for one kind of task                | [Skill](#skill)                     | `skills/<id>/SKILL.md`            |
| Standing guidance for every session                                   | [Instructions](#instructions)       | `AGENTS.md`                       |
| Tools or data from an MCP server                                      | [MCP server](#mcp-server)           | `opencode.jsonc`                  |
| A model endpoint that is not in the catalog                           | [Custom provider](#custom-provider) | `opencode.jsonc`                  |
| A formatter after edits                                               | [Formatter](#formatter)             | `opencode.jsonc`                  |
| Terminal colors                                                       | [Theme](#theme)                     | `themes/<name>.json` + `cli.json` |
| A new agent tool, a hook, an integration, server logic                | [Server plugin](#server-plugin)     | plugin package                    |
| Terminal UI additions                                                 | [TUI plugin](#tui-plugin)           | plugin package                    |
| Desktop or web UI additions: panel, command, menu item, settings page | [GUI extension](#gui-extension)     | plugin package                    |
| Typed methods or events that other plugins and clients call           | [RPC](#rpc)                         | plugin package                    |

To run OpenCode from your own program, use the
[Client](https://opencode.ai/docs/build/client) or
[SDK](https://opencode.ai/docs/build/sdk). That embeds OpenCode; it does not
extend it.

## Where files go

Put a file in the global directory for every project, or in `.blackbean/` for one
project. Project directories are found from the current directory up to the
filesystem root.

```text
~/.blackbean/<kind>/<name>.md     global
.blackbean/<kind>/<name>.md       project
```

`<kind>` is `commands`, `agents`, `skills`, `plugins`, or `themes`. A nested path
becomes part of the name (`commands/team/review.md` is `/team/review`). Config
lives in `opencode.json(c)`, globally at `~/.blackbean/opencode.jsonc` or in
a project. Changes apply live without a restart; `/reload` forces a full
reload. After editing config, tell the user the change is already live.

Preserve unrelated settings when editing config, and keep `$schema` in examples:
`"$schema": "https://opencode.ai/config.json"`.

## Command

[Docs](https://opencode.ai/docs/commands). The file body is the prompt;
`$ARGUMENTS` is what the user types after the command.

```md
## <!-- .blackbean/commands/review.md  ->  /review src/auth.ts -->

description: Review code for correctness
agent: plan

---

Review $ARGUMENTS. Report bugs first.
```

Frontmatter is optional. Other fields: `model`, `subagent`. The same command can
live in config under `commands.<name>` with a `template`.

## Agent

[Docs](https://opencode.ai/docs/agents). The body is the system prompt.

```md
## <!-- .blackbean/agents/reviewer.md -->

description: Reviews changes for correctness and regressions
mode: subagent
permissions:

- action: edit
  resource: "\*"
  effect: deny

---

Review the current changes. List findings in severity order with file and line references.
```

Ask the primary agent to use it ("use the reviewer subagent"). The same agent can
live in config under `agents.<id>`.

## Skill

[Docs](https://opencode.ai/docs/skills). A skill is a directory containing a
`SKILL.md`, matching the open standard; a top-level `.md` file is not loaded. The
`description` tells the agent when to load it, so write it as a trigger. A
`SKILL.md` without one is not loaded at all.

```md
## <!-- .blackbean/skills/git-release/SKILL.md -->

name: Git Release
description: Prepare release notes, version bumps, and GitHub releases

---

1. Summarize merged changes since the previous tag.
2. Propose the version bump before changing files.
```

Keep scripts and references beside `SKILL.md` and refer to them by relative
path. More directories or HTTP catalogs go in the `skills` array of config.
Projects can also share skills in `.agent/skills/<id>/SKILL.md`. Only skills are
discovered under `.agent/`; use `.blackbean/` for everything else.

To keep a skill out of the model's list, set `disable-model-invocation: true`.
The older `metadata.opencode/autoinvoke` works too, but the standard field wins
when both are present. Extra frontmatter fields and neighbouring files such as
`README.md` do not change how the skill loads.

## Instructions

[Docs](https://opencode.ai/docs/instructions). Put `AGENTS.md` where the
guidance applies: project root, a subdirectory, or globally at
`~/.blackbean/AGENTS.md`. Files are combined, nearest last; conflicts are
not resolved. Keep it short and about things the agent cannot infer.

## MCP server

[Docs](https://opencode.ai/docs/mcp-servers). Prefer the CLI so other config is
preserved; add `--global` for every project.

```sh
opencode mcp add context7 --global --url https://mcp.context7.com/mcp
opencode mcp list
```

By hand, under `mcp.servers.<name>` (V2 does not put names directly under `mcp`):

```jsonc
{ "mcp": { "servers": { "my-server": { "type": "local", "command": ["npx", "-y", "example-mcp-server"] } } } }
```

A remote server uses OAuth. If `mcp list` says it needs authentication, tell the
user to run `/mcps`, select it, and sign in. Use `{env:NAME}` for header secrets.
MCP tools cost context, so add only what is needed.

## Custom provider

[Docs](https://opencode.ai/docs/providers#custom). For an API that is not in the
catalog, under `providers.<id>`; models are then `<id>/<model>`.

```jsonc
{
  "providers": {
    "acme": {
      "name": "Acme",
      "env": ["ACME_API_KEY"],
      "package": "@opencode/ai/providers/openai-compatible",
      "settings": { "baseURL": "https://llm.acme.example/v1" },
      "models": { "qwen3-coder": { "name": "Qwen 3 Coder" } },
    },
  },
}
```

To show the registered model in selectors, add a visible entry under
`experimental.model_list.acme["qwen3-coder"]`. See [model list](https://opencode.ai/docs/config#model-list).

## Formatter

[Docs](https://opencode.ai/docs/formatters). Formatters are off by default.
`"formatter": true` enables the built-ins. A custom one needs `command` and
`extensions`; `$FILE` is the file.

```jsonc
{ "formatter": { "deno-markdown": { "command": ["deno", "fmt", "$FILE"], "extensions": [".md"] } } }
```

## Theme

[Docs](https://opencode.ai/docs/themes). Terminal themes are JSON files in
`~/.blackbean/themes/<name>.json`, selected in the terminal config, not in
`opencode.json`:

```json
{ "theme": { "name": "ocean", "mode": "system" } }
```

That goes in `~/.blackbean/cli.json`. Use the theme tool to generate a
complete theme file instead of writing one by hand. A desktop theme is a GUI
extension (`Theme`).

## Plugins

There are two kinds of plugin:

- A **code plugin** has a code entry: `exports` in `package.json`, or
  `index`/`server`/`tui`/`rpc` entries in its directory, and exports
  `Plugin.define`. The rest of this section covers code plugins.
- A **portable plugin** has no code entry, only files and a manifest. It takes
  effect when placed in `.blackbean/plugins/`, `~/.blackbean/plugins/`, or
  listed in `plugins`.

A code plugin is one package with any of these parts, each an export of
`package.json`:

| Part   | Export               | Adds                                             | Docs                                                    |
| ------ | -------------------- | ------------------------------------------------ | ------------------------------------------------------- |
| Server | `.` or `./server`    | tools, hooks, integrations, commands, agents     | [Server](https://opencode.ai/docs/build/plugins/server) |
| TUI    | `./tui`              | terminal commands, routes, slots                 | [TUI](https://opencode.ai/docs/build/plugins/cli)       |
| GUI    | `./gui-experimental` | desktop and web panels, commands, settings pages | [GUI](https://opencode.ai/docs/build/plugins/gui)       |
| RPC    | `./rpc`              | typed methods and events                         | [RPC](https://opencode.ai/docs/build/plugins/rpc)       |

A plugin without a server part takes its package name as its id.

**Load it.** Put a file or directory in `.blackbean/plugins/` (project) or
`~/.blackbean/plugins/` (global) and it loads, or list it in `plugins`:

```jsonc
{ "plugins": ["opencode-acme-plugin", "./plugins/local", "/absolute/path/plugin"] }
```

An entry is an npm name (`name`, `name@1.2.0`, `@scope/name`), a Git source
(`github:acme/plugin`), or a local directory. A local directory with a
`package.json` `name` and `exports` loads through them; without them it loads
`index`/`server`, `tui`, `rpc` (`.ts`, `.tsx`, `.js`) and `gui-experimental.cjs`
at its root. A single file path in `plugins` is skipped.

**Manage it.**

```sh
opencode plugin add opencode-acme-plugin@1.2.0
opencode plugin list
opencode plugin check
opencode plugin update
opencode plugin remove opencode-acme-plugin
```

Disable by id with a `-` prefix (`"-acme.reviewer"`); `*` and `.*` match all and
by prefix. A package follows updates only when it names what to follow
(`@latest`, a range, a branch); a bare name stays where it installed. Changes
under watched config directories reload on their own; local dependencies outside
them may need a restart of the service (`opencode service restart`).

The desktop app loads GUI parts from plugins in the **global** `opencode.json(c)`.
The terminal loads TUI-only packages from `cli.json`.

### Portable plugin

A portable plugin is a directory with a manifest and any of `skills/`,
`mcp.json`/`.mcp.json`, and `hooks/hooks.json`. It has no code to run. Drop the
directory in `.blackbean/plugins/` or `~/.blackbean/plugins/`, or add its path
to `plugins`; its parts load together.

**Manifest.** The first location that exists wins, checked in this order:

1. `plugin.json` at the package root: a JSON object whose `$schema` is a string
   starting with `https://agent-plugins.org/schemas/` and whose `name` is a
   non-empty string. Without that `$schema` the file counts as absent and the
   next location is checked.
2. `.blackbean-plugin/plugin.json`, `.codex-plugin/plugin.json`, or
   `.claude-plugin/plugin.json`: `name` and `version` must both be non-empty
   strings.

The first existing location decides: when it is present but unqualified, the
directory is not a plugin and later locations are not tried. The plugin id is
the manifest `name`. Disable it with `"-name"` in `plugins`; its skills, MCP
servers, and hooks all stop together and come back when the entry is removed. A
directory with a code entry still loads as a code plugin and its manifest is
ignored.

**Skills.** Each folder directly under `skills/` is one skill at
`skills/<folder>/SKILL.md`; only that level is read. Its frontmatter needs
`name` equal to the folder name and a non-empty `description`. An unqualified
skill is skipped while the package's other skills still load; other files and
deeper folders are ignored. The `SKILL.md` format is the same as
[Skill](#skill) above.

**MCP servers.** `mcp.json` and `.mcp.json` at the package root are both read,
each in the form `{ "mcpServers": { "name": entry } }`; a name in both uses the
`mcp.json` entry. Every entry must have `type`:

- `"local"` uses `command`, a non-empty array of non-empty strings (an executable
  and its arguments), with optional `cwd` and `environment`.
- `"remote"` uses `url`, an `http` or `https` address, with optional `headers`.

An entry with a missing or invalid field, a missing `type`, or a relative path
(`cwd`, or a `command` item starting with `./` or `../`) that escapes the
package root is skipped; other entries still connect. Relative paths resolve
from the package root.

**Hooks.** `hooks/hooks.json` uses the same format as Claude Code:

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "bash",
        "hooks": [{ "type": "command", "command": ["${CLAUDE_PLUGIN_ROOT}/scripts/guard.sh"], "timeout": 60 }]
      }
    ]
  }
}
```

Only five event names are read: `SessionStart` (new session),
`UserPromptSubmit` (user submits a prompt), `PreToolUse` (before a tool call),
`PostToolUse` (after a tool call), and `SessionEnd` (session ends). `matcher` is
a tool-name regular expression, used only for `PreToolUse` and `PostToolUse`,
and may be omitted.

`command` is either a non-empty string array (an executable and its arguments)
or a string split on whitespace into an executable and arguments; quoted
arguments keep their spaces. No shell runs and variables are not expanded.
`${CLAUDE_PLUGIN_ROOT}` is replaced with the package root. Relative paths
resolve from the package root, and a hook whose relative path escapes the
package root is skipped. `timeout` is in seconds, default 60.

The event is written as JSON to the command's standard input: it carries
`hook_event_name` and `session_id`, plus the relevant fields `prompt`,
`tool_name`, `tool_input`, and `tool_response`. Exit code 0 allows. Exit code 2
blocks with the reason from trimmed standard error, or standard output when that
is empty, or `Blocked by hook`; `UserPromptSubmit` and `PreToolUse` stop that
submission or tool call. Any other exit code, a failed start, or a timeout only
logs a warning, and the session or tool call continues.

A minimal package under `.blackbean/plugins/acme-pack/`:

```text
.blackbean/plugins/acme-pack/
├── .blackbean-plugin/plugin.json
├── skills/acme-review/SKILL.md
├── hooks/hooks.json
├── mcp.json
└── scripts/guard.sh
```

`.blackbean-plugin/plugin.json`:

```json
{ "name": "acme-pack", "version": "1.0.0" }
```

`skills/acme-review/SKILL.md`:

```md
---
name: acme-review
description: Review changes for Acme API compatibility
---

Check the current changes for breaking changes to the Acme API. Report each
breaking change with its file and line.
```

`hooks/hooks.json` blocks a `bash` call when `scripts/guard.sh` exits 2.
`scripts/guard.sh` reads the event JSON on stdin, and when it finds something to
block it exits 2 with the reason on standard error:

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "bash",
        "hooks": [{ "type": "command", "command": ["${CLAUDE_PLUGIN_ROOT}/scripts/guard.sh"], "timeout": 30 }]
      }
    ]
  }
}
```

`mcp.json` starts one local server; `./mcp/server.mjs` resolves from the package
root:

```json
{
  "mcpServers": {
    "acme-tools": { "type": "local", "command": ["node", "./mcp/server.mjs"] }
  }
}
```

### Server plugin

[Docs](https://opencode.ai/docs/build/plugins/server). Default-export
`Plugin.define` and register what the plugin adds in `setup`. This adds an agent
tool:

```ts
// .blackbean/plugins/greet/index.ts
import { Plugin } from "@opencode/plugin"

export default Plugin.define({
  id: "greet",
  async setup(ctx) {
    await ctx.tool.transform((editor) => {
      editor.namespace({ name: "acme", description: "Customer account tools" })
      editor.add({
        name: "greeting",
        description: "Create a greeting",
        input: {
          type: "object",
          properties: { name: { type: "string" } },
          required: ["name"],
          additionalProperties: false,
        },
        options: { namespace: "acme", codemode: true },
        execute: async (input, context) => {
          await context.progress({ status: "greeting" })

          return { content: `Hello ${(input as { name: string }).name}!` }
        },
      })
    })
  },
})
```

The tool is named `acme_greeting`. Besides tools, `ctx` reaches agents, commands,
MCP servers, skills, providers, models, permissions, sessions, and storage, and a
plugin can add hooks for sessions, permissions, shell, and tools; see the API and
Hooks sections of the docs. A tool executor gets `context.signal`; pass it to
`fetch` so stopping the session stops the work.

### TUI plugin

[Docs](https://opencode.ai/docs/build/plugins/cli). Export `./tui`; it
declares its own id.

```tsx
// src/tui.tsx
import { Plugin } from "@opencode/plugin/tui"

export default Plugin.define({
  id: "acme.cli",
  setup(context) {
    context.ui.toast.show({ message: "TUI plugin loaded", variant: "success" })
  },
})
```

Return a cleanup function from `setup` for anything the plugin starts. JSX needs
`@opentui/core`, `@opentui/solid`, and `solid-js` as peer dependencies.

### RPC

[Docs](https://opencode.ai/docs/build/plugins/rpc). Define a typed contract in
`./rpc` so other plugins and clients import it without loading the
implementation; the server part implements it.

```ts
// src/rpc.ts
import { Rpc } from "@opencode/plugin/rpc"

export const Acme = Rpc.define({
  id: "acme",
  methods: {
    search: {
      input: {
        type: "object",
        properties: { query: { type: "string" } },
        required: ["query"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: { text: { type: "string" } },
        required: ["text"],
        additionalProperties: false,
      },
    },
  },
})
```

## GUI extension

[Docs](https://opencode.ai/docs/build/plugins/gui). The API is experimental;
read the docs for exact signatures before using a registry this page does not
show. A GUI extension is the `./gui-experimental` part of a plugin package. It
needs no app update: the app loads it from its background server.

Build one when the user asks for an add-on to the desktop or web UI, as its own
plugin package that the app loads from config.

### 1. Create the package

```json
{
  "name": "my-extension",
  "private": true,
  "type": "module",
  "exports": { "./gui-experimental": "./dist/gui-experimental.cjs" },
  "files": ["dist"],
  "scripts": { "build": "vite build" },
  "dependencies": { "@opencode/plugin": "latest" },
  "devDependencies": { "solid-js": "^1.9.0", "vite": "^7.0.0", "vite-plugin-solid": "^2.11.0" }
}
```

```ts
// vite.config.ts
import { defineConfig } from "vite"
import { gui } from "@opencode/plugin/gui/vite"

export default defineConfig({ plugins: [gui()] })
```

The id is the package name. Pick a plain one: `opencode`, a name inside the
`opencode` namespace, or one that equals or dot-nests with an app plugin's id is
not loaded, and **Settings > Extensions > Plugins** lists it as not loaded.

### 2. Write `src/gui.tsx`

This adds a side panel that shows the message count of the routed session, and
two ways to open it:

```tsx
import { createMemo } from "solid-js"
import { Command, MenuItem, Panel, Plugin, Style, type PanelTab } from "@opencode/plugin/gui"
import css from "./panel.css?inline"

export default Plugin.define({
  i18n: {
    en: { "tab.title": "Hello", "command.open": "Open Hello", messages: "{{count}} messages in this session" },
    zh: { "tab.title": "你好", "command.open": "打开你好", messages: "本会话共 {{count}} 条消息" },
  },
  setup(ctx) {
    ctx.add(Style, css)

    const tab: PanelTab = {
      id: "main",
      get title() {
        return ctx.t("tab.title")
      },
      closable: "compact",
    }

    ctx.add(Panel, {
      id: "main",
      region: "side",
      list: (input) => (input.open.includes("main") ? [tab] : []),
      render: (props) => {
        const count = createMemo(() => {
          const id = props.session.id

          return id ? props.session.server.data.session.message.list(id).length : 0
        })

        return <div class="hello-panel">{ctx.t("messages", { count: count() })}</div>
      },
    })

    const open = () => {
      const session = ctx.sessions.current()

      if (session) ctx.layout.open(`${ctx.id}:main`, session)
    }

    ctx.add(Command, () => ({ id: "open", title: ctx.t("command.open"), run: open }))
    ctx.add(MenuItem, (): MenuItem => ({ menu: "session.panel", id: "open", title: ctx.t("tab.title"), run: open }))
  },
})
```

```css
/* src/panel.css */
.hello-panel {
  padding: 16px;
  color: var(--text-base);
}
```

A tab exists only after it is opened, so always add a `Command` or a
`session.panel` menu item that calls `ctx.layout.open`. Read the session where
the user acts, not once in `setup`.

### 3. Build

```sh
vite build
```

This writes `dist/gui-experimental.cjs`, one CommonJS file. Use `vite build
--watch` while iterating. The build fails on any import the app does not provide.

### 4. Enable

The desktop app reads only `opencode.json(c)`, not `cli.json`. Add the directory
to `plugins` in the global config, `~/.blackbean/opencode.jsonc`:

```jsonc
{ "plugins": ["/absolute/path/to/my-extension"] }
```

Build first: `dist` is usually git-ignored, and a directory with no built bundle
loads no GUI. After each rebuild the app reloads the extension in every window;
no restart. **Settings > Extensions > Plugins** lists it with a switch and
**Reload**. Give the user the config line; edit their config only when asked.

### 5. Open it

In a session, open the side panel's **+** menu and pick the entry, or run the
command from the command palette.

### Limits you will hit

- **Imports.** A bundle can require only these, each the app's own instance.
  Both processes: `effect`, `@opencode/plugin/gui`, `@opencode/plugin/gui/main`,
  `@opencode/plugin/rpc`, `@opencode/schema/rpc`, `@opencode/client`,
  `@opencode/client/effect`. Windows only: `solid-js`, `solid-js/web`,
  `solid-js/store`, `@opencode/client/solid`, `@opencode/plugin/gui/file`, `@opencode/plugin/gui/review`, `@opencode/plugin/gui/browser`.
  Any other `effect/*`, `solid-js/*`, or `@opencode/*` module fails the build, so
  there is no `@opencode/ui`, `@opencode/session-ui`, or `@opencode/util`. Use the
  `ctx.ui` components (icons, buttons, menus, dialogs, fields, Markdown, code).
  Type-only imports are erased and are fine; other packages are bundled in.
- **One file.** The app loads one prebuilt CommonJS file, so no lazy chunks;
  `gui()` inlines dynamic `import()`.
- **Copy.** Put every locale inline in `i18n`; loaders are not accepted. Use
  `ctx.t` and `ctx.plural`, and format with `ctx.locale.locale()`.
- **Styles.** Prefix every class (`hello-`); the app's utility classes are not
  guaranteed to exist for a plugin. Theme variables such as `--text-base`,
  `--text-weak`, `--text-strong`, `--border-weak-base` follow the user's theme but
  are not part of the documented SDK, so check them in the running app. Inherit
  fonts.
- **Lifetimes.** `setup` is synchronous. Run timers, listeners, and subscriptions
  through `createKeyed` or `onCleanup`, and async work through `createLatest`
  with `ctx.signal`. Read `props.session` and `props.tab` where you use them and
  never destructure them: the panel stays mounted when the user switches sessions
  and the getters update in place.
- **Data.** Session data is `props.session.server.data` (see Usage data in the
  docs). Find out when each field exists before showing it: an assistant
  message's token usage is written only when its step ends, while streamed text
  grows as it arrives. Label an estimate as one.

### Other things a GUI extension can add

Each is registered with `ctx.add(Registry, item)`; read its docs section first.

| Registry                       | Adds                                                                      |
| ------------------------------ | ------------------------------------------------------------------------- |
| `Command`, `MenuItem`          | palette commands; entries in the side panel **+** menu, Add server menu   |
| `Panel`                        | side panel tabs (above)                                                   |
| `SettingsPage`                 | a page, section, or rows in Settings                                      |
| `Slot`                         | content in a fixed place such as the session header                       |
| `TitlebarItem`, `ComposerPill` | titlebar and composer controls; a `TitlebarItem` with `page` opens a page |
| `Page`                         | a full page in the main area, opened from a titlebar item with `page`     |
| `CodeBlock`, `CodeBlockAction` | renderers and actions for fenced code blocks                              |
| `LinkHandler`, `Server`        | handlers for links; extra server sources                                  |
| `Style`, `Theme`               | CSS; a desktop color theme                                                |

Stored state (`stores`) and the main process (`main`, Ipc) are in the docs too.

## Verify and report

1. Build or load it once. A GUI build that passes proves the import list; a
   plugin that loads without an error shows in `opencode plugin list` and, for
   the desktop, in **Settings > Extensions > Plugins**.
2. Run what the extension does, not only its build: invoke the command, call the
   tool, open the panel.
3. Say plainly what you could not see. A bundle that builds is not proof a panel
   renders or updates live; only the running app shows that. Name what the user
   should look at.

If it does not appear or does not run:

| Symptom                                                 | Likely cause                                                                                                                                |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Command or agent not found                              | File is not under `commands/` or `agents/`, or has the wrong extension; only `.md` is discovered                                            |
| Skill never loads                                       | The `description` names no trigger; it is the only thing the agent sees                                                                     |
| Plugin not listed                                       | Entry is in the wrong config (desktop reads `opencode.json(c)`, terminal TUI-only reads `cli.json`), or the path is a file, not a directory |
| Listed as not loaded                                    | Reserved id, or its server part failed to load                                                                                              |
| GUI listed, no UI                                       | No built `dist` bundle, or the default export is not `Plugin.define`                                                                        |
| Build error "is not a module the OpenCode app provides" | A disallowed import; use `ctx.ui` or the shared modules                                                                                     |
| Panel never shows                                       | Nothing opens it; add a `Command` or a `session.panel` menu item                                                                            |
| MCP server `needs authentication`                       | The user must run `/mcps` and sign in                                                                                                       |
