# Built-in GUI plugins

Every feature of the desktop and web app that is not the core shell is a built-in GUI plugin: the terminal, review, files, the browser, SSH, WSL, the updater and more. Each one builds only on the GUI plugin SDK in [`packages/plugin/src/gui`](../plugin/src/gui), the same `@opencode/plugin/gui` that third-party plugins use. The SDK is typed so that the common bugs fail to compile or fail the lint, and every declaration has TSDoc, so editor hovers answer most questions. This guide shows how the parts fit, with code from the plugins that ship. [Build your first plugin](#build-your-first-plugin) walks through [`src/pairing`](src/pairing), a small built-in that uses both processes. `bun run lint` checks every code block marked with its source against that source.

- Window SDK: `@opencode/plugin/gui` ([`index.ts`](../plugin/src/gui/index.ts))
- Main-process SDK: `@opencode/plugin/gui/main` ([`main.ts`](../plugin/src/gui/main.ts))
- Host-only, never published: `@opencode/plugin/gui/host` ([`host.ts`](../plugin/src/gui/host.ts)): `compose`, the bridge protocol and the plugin bundle evaluator
- Built-ins only, never published: `@opencode/plugin/gui/builtin` ([`builtin.ts`](../plugin/src/gui/builtin.ts)): `onIdle`, store migrations, lazily loaded locales (`builtinCatalog`), and the registry fields and host abilities no third-party plugin needs (see [Built-in only](#built-in-only))
- Rules for agents: [`AGENTS.md`](AGENTS.md)

```mermaid
flowchart LR
  subgraph main["Electron main (desktop only)"]
    mh["main host<br/>packages/desktop/src/main/plugin"] --> me["main.ts entries"]
  end
  subgraph window["Each window (desktop or web)"]
    wh["window host<br/>packages/app/src/runtime/plugin"] --> we["renderer.tsx entries"]
    we -- "ctx.add(Registry, item)" --> wh
    we -- "Contract (in process)" --> other["other plugins"]
  end
  me -- "Ipc: methods, state, events<br/>(schemas over the bridge)" --> we
```

## Anatomy

```text
src/pairing/
├── index.ts          Plugin.define: os, stores, icons, i18n
├── contract.ts       tokens other code may import: Ipc, Contract, Registry
├── renderer.tsx      window entry, default export Plugin.Setup<typeof definition>
├── main.ts           main entry, default export Plugin.MainSetup (desktop only)
├── page.tsx          heavy UI, loaded with lazy()
├── icons/pair.svg    the plugin's own icons
└── i18n/en.ts        English copy
```

Unit tests of logic that carries a contract sit beside the code as `*.test.ts`, as in `src/ssh/` and `src/updater/`.

`Plugin.define` is the manifest, the same call a third-party plugin's `./gui-experimental` makes. The host lists attach each built-in's lazy `windowEntry` and `mainEntry`. The host reads the manifest before any entry loads. No definition declares an id: the host gives a built-in its key in `compose`, and a bundle the server plugin's id, as `ctx.id`. That id prefixes every id the plugin creates: commands, panel keys, stored keys, contract and Ipc ids.

| Field    | What it declares                                                              | In the context        |
| -------- | ----------------------------------------------------------------------------- | --------------------- |
| `os`     | The operating systems it runs on; omit it to run everywhere, the web included |                       |
| `stores` | Window state the host loads before it is read                                 | `ctx.stores.name`     |
| `icons`  | The plugin's own icons, each an SVG document (see [Icons](#icons))            | `ctx.icons.name`      |
| `i18n`   | The plugin's copy                                                             | `ctx.t`, `ctx.plural` |

Contracts are not declared: a plugin provides its own with `ctx.provide` and reads others' with `ctx.use` at runtime.

- [`src/renderer.ts`](src/renderer.ts) and [`src/main.ts`](src/main.ts) list the built-ins, each through `compose` from `@opencode/plugin/gui/host`. These are the only files that name built-ins. "Built-in" is the host's flag for what these lists load, as the TUI marks its built-ins; the definitions themselves are ordinary `Plugin.define` calls.
- Another plugin imports only your `contract.ts`.
- A window entry loads with the app. Keep it small and put heavy UI behind `lazy()`.

## The context

Setup receives one context. Components read the same object with `usePlugin<typeof definition>()`.

| Member                    | Window                                                                                      | Main                                 |
| ------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------ |
| Host APIs                 | `ctx.layout`, `ctx.sessions`, `ctx.storage`, `ctx.desktop`, … (see the [catalog](#catalog)) | `ctx.storage`, `ctx.windows`, …      |
| Another plugin's contract | `ctx.use(token)`: `Accessor<Live<T>>`                                                       |                                      |
| Your own main entry       | `ctx.main(Ipc)`: its `IpcClient`                                                            |                                      |
| Declared stores           | `ctx.stores.name`: `Persisted`, or `(session) => Persisted`                                 | `ctx.storage.store(key, options)`    |
| Declared icons            | `ctx.icons.name`: the icon's name, for every SDK icon field and `ctx.ui.Icon`               |                                      |
| Contribute to a registry  | `ctx.add(Registry, item)`                                                                   | `ctx.add(MenubarItem, item)`         |
| Provide a contract        | `ctx.provide(Contract, impl)`                                                               | `ctx.provide(Ipc, impl)`             |
| Lifetime                  | Solid's `onCleanup` and `ctx.signal`                                                        | `ctx.onCleanup(fn)` and `ctx.signal` |
| Copy                      | `ctx.t(key, params)`, `ctx.plural(key, count)`                                              | the same                             |

- Host APIs are getters: an API you never read costs nothing.
- No host API throws before the app interface mounts: reads return their documented defaults (`ctx.layout.ready()` is false), and writes such as `ctx.layout.open` wait, then apply in call order. A dialog `ctx.dialogs.open` opens meanwhile shows after the interface's first render.
- Registries and contracts are tokens: `ctx.add(Command, …)`, `ctx.provide(FileTree, …)`.
- A plugin provides only tokens under its own id (`<id>` or `<id>.<name>`): the window provides contracts, main provides Ipcs. The host throws for any other.
- Bind each contract component with `bindPlugin` during the provider's setup so `usePlugin` reads the provider's context, not the consumer's. Props retain their getters. Leave data methods such as `Changes.diffs()` unwrapped. Annotate the bound component's props: TypeScript cannot infer them inside `ctx.provide`.

```tsx
ctx.provide(FileTree, { Tree: bindPlugin((props: FileTreeProps) => <Tree {...props} />) })
```

- Labels follow the language only when the host reads them again. Contribute an item with labels in the function form, `ctx.add(Command, () => ({ ... title: ctx.t("open") ... }))`: the window runs the function again when what it reads changes, and main reads it on every list. A plain `title: ctx.t("open")` in a fixed item keeps the language it was read in.
- An item with a field of a literal type (`hidden: true`, a `section`, an `icon`, a menu name) needs a return annotation in the function form, `(): Command => ({ ... })`, or no overload matches.
- Objects the host keeps stable read their labels from getters, `get title() { return ctx.t("title") }`: the tabs `Panel.list` returns, and items with a `render`, such as panels and settings pages.

```ts
const setup: Plugin.Setup<typeof definition> = (ctx) => {
  const changes = ctx.use(Changes) // Accessor<Live<Changes>>
  const prefs = ctx.stores.prefs.value // loaded before setup
  ctx.add(Command, () => ({ id: "open", title: ctx.t("open"), run: () => ctx.layout.settings(ctx.id) }))
}
```

### Lifetimes

```mermaid
stateDiagram-v2
  [*] --> loading: enabled
  loading --> active: setup settled
  loading --> failed: setup threw
  active --> failed: an effect threw
  active --> loading: reload
  active --> disabled: disabled
  active --> [*]: window closed
  note right of active
    Everything registered through ctx is withdrawn on leaving:
    contributions, contracts, Ipc listeners, dialogs, embeds.
    A registration made after its owner ended is withdrawn at once.
  end note
```

- A registration ends with the current Solid owner: a component, a `createKeyed` run, or else the plugin.
- Teardown of other work: return a cleanup from setup, as server and TUI plugins do, or use `onCleanup` in the window and `ctx.onCleanup` in main.
- Window setup is synchronous: its `Cleanup | void` return type rejects async functions, and the host fails thenable-returning JavaScript setups instead of waiting for them. Put async work in `createKeyed` or `createLatest`, with `ctx.signal` or a signal derived from it. Only main setup may be async. After each `await` there is no owner; return if the signal aborted before registering or changing state. Late registrations remain safe: the host releases them when the owner or instance ended.

The project menu (`src/details/location-menu.tsx`) keeps a session's uncommitted changes loaded only while review is
active and the menu shows. When review restarts or goes away, the outer run ends and its watch goes with it:

```tsx
createKeyed(ctx.use(Changes), (changes) =>
  createKeyed(
    () => props.shown && props.screen,
    (screen) => onCleanup(changes.watch(screen, "details")),
  ),
)
```

### The routed session

```mermaid
flowchart LR
  route["route: A → B → A"] --> objects["MountedSession objects: A₁, B₁, A₂"]
  route --> screen["one SessionScreen: file, comment, composer"]
  objects -- "props.session / input.session (getters)" --> renders["panel and slot renders, mounted once"]
  objects -- "ctx.sessions.current()" --> setup["setup and handlers"]
  screen -- "ctx.screen.current()" --> actions["actions on the routed session"]
```

- Each routed session gets its own frozen `MountedSession`: `key`, `id`, `tab`, `server`, `directory` and `visit` never change on one object, and `location`, `project` and the other fields read that session's data, never the route's. It has nothing that acts on another session.
- A session that moves to another directory gets a new object too, with the new `directory` and the same `key` and `visit`. Key per-session state by `key`.
- Renders stay mounted. The host hands them the next object through a reactive getter, so read `props.session` (panels), `input.session` (slots) or `state.session` (tab labels) where you use it, and never copy it into a variable.
- The workspace files, line comments and composer follow the route, so they belong to the session screen. An action through it targets the session routed at that moment. Read it inside a render or a handler, not once in setup. Key per-screen state, such as cached tab objects, by the screen; key per-session state by `session.key`.
- `ctx.screen.current()` and `ctx.sessions.current()` are published together in one batched effect after the screen's first render, with v2's original session-mount timing. Renders already receive their owning screen and session directly. Both public accessors are undefined during the first render, on Home, on a draft, before the interface mounts and once the route leaves the mounted screen. The screen has no `session` property.
- A panel that sets `newSession: true` also lists and renders on a draft, the new-conversation screen. There `props.session` is a draft context: a `MountedSession` with an empty `id`, a `key` of the form `${server id}\ndraft:${draft id}`, and the draft's server, directory and project. `props.screen` is the draft's own files, comments and composer. Both accessors above stay undefined, so act on `props.session` and `props.screen`. While the draft's strip stores no tab of the panel, the host lists what `list` returns for an empty `open`, so return the tab a draft starts with. The strip lives in memory: `Layout` calls that pass the draft context change it and store nothing, session stores opened for it live in memory too, and the strip has no launchers and no New tab view.
- All panel callbacks take one named input: `list({ session, screen, open })`, `render({ tab, session, screen })`, `focus({ tab, session, screen, restored })`, `enter({ tab, session, screen })`, `close({ tab, session, screen })`, `reopen({ tab, session, screen })`, `normalize({ id, session, screen })`. Session fields are getters; the screen is the constant owning screen. Render tab fields are live getters too; lifecycle callbacks receive their event's tab. Stored ids and `restored` describe that call. Do not destructure live getters. Every `session.*` slot gets a non-null `screen`; `window.bottom` does not.
- Render effects can run before public publication too: change-list views call `Changes.watch(input.screen, source)`, not `ctx.screen.current()`, so their first demand is never lost.
- `fallback: true` opts a tab into selection when the stored selection is missing or cannot be selected; false or omission opts out. The host takes the first eligible regular tab, then a built-in's `first` tab, then a pinned tab, preserving order within each tier. Closing a tab still selects its neighbour.
- A `session.panel` menu item's `primary: true` makes the strip's + run it directly; the first primary item in `order` wins. It does not run automatically when an empty side region opens: the host shows its New tab view with the non-primary items that are not already open. `opened: true` hides an ordinary item from that launcher list, but not from the + menu.

```ts
ctx.add(Panel, {
  id: "main",
  region: "side",
  list: (input) => (input.open.includes("main") ? [tab] : []),
  // Runs once; `props.session` returns B's object after a switch to B, without a remount.
  render: (props) => <View session={props.session} screen={props.screen} tab={props.tab} />,
})

// The composer follows the route, so it belongs to the screen: the file reaches the session routed when this runs.
ctx.add(Command, () => ({
  id: "attach-readme",
  title: ctx.t("command.attachReadme"),
  enabled: !!ctx.screen.current(),
  run: () => ctx.screen.current()?.composer.attach({ type: "file", path: "README.md" }),
}))
```

### Referencing a subject

Attach a `type: "note"` part to reference a subject outside workspace lines. Set `comment: ""` to attach only the
subject: the model reads "The user referenced <subject>." With a comment it reads "The user made the following
comment regarding <subject>: <comment>" instead.

For an uncommented note, optional `title` supplies the primary heading. Optional `subtitle` supplies a plain-text
footer beside the icon, with or without a comment. Each defaults to `label` when omitted. For example, the browser
uses a selector as `title` and its localized annotation label as `subtitle`; a comment replaces only the heading.
These display fields do not change `subject`. Both survive draft storage, sent-message metadata and restoration.
Only the process-bound `live` reference is dropped when a stored draft or sent message is restored.

### Quoting selected content

Attach a `type: "quote"` part with a `commentID`, then call `screen.composer.focus(commentID, { anchor })` to open its
optional comment beside the source. `anchor(size)` returns the editor's physical viewport `{ top, left }` for its
current `width` and frozen opening `height`. It is first called after measurement (never with an unmeasured zero
height), then again on scroll, resize, and changes to reactive values it reads. The editor holds its opening bottom
edge as its input grows upward. Return `undefined` when the source is hidden or gone to fall back to the quote's
composer tile. The anchor is client-only and never persisted. Omitting the options
anchors the editor to the tile, as clicking that tile does. To quote without opening a comment, call
`screen.composer.focus()` instead; the built-in selection toolbars offer this through Alt-click.

The built-in terminal follows manual scrolling until new output or a grid resize invalidates the captured source.
It then falls back to the quote's composer tile without closing the editor or discarding its unsaved comment.

## Primitives

| Primitive                                        | Use it for                                                                     |
| ------------------------------------------------ | ------------------------------------------------------------------------------ |
| `Plugin.define(definition)`                      | The manifest, typed so `Plugin.Setup<typeof definition>` sees the declarations |
| `compose({ id: definition })` (host only)        | A process's list of built-ins, keyed by id                                     |
| `Registry.define<T>(id)`                         | A list your plugin owns and others contribute to                               |
| `Contract.define<T, Id>(id)`                     | An in-process API one plugin provides to others                                |
| `Ipc.define(spec)`                               | The main ↔ window contract                                                    |
| `Store.global` / `Store.session`                 | Declared window state the host loads before you read it                        |
| `createKeyed(source, fn, { otherwise, equals })` | Side effects per provider generation or per value; the only sanctioned effect  |
| `createLatest(source, fetch)`                    | Async data that never suspends and drops stale replies                         |
| `createVisitState(initial)`                      | State that resets each time the user routes back to the session                |
| `usePlugin` / `usePanel` / `useDrawer`           | The context, the panel frame, and the narrow-screen drawer in components       |
| `bindPlugin(component)`                          | One contract component under its provider's context; data methods stay plain   |
| `onIdle(fn)` (built-ins only)                    | Preloading a lazy chunk while the app is idle                                  |

[Lifetimes](#lifetimes) shows `createKeyed` in files.

```ts
// Forget a selection when the user goes Home and back.
const [selected, setSelected] = createVisitState<string | undefined>(undefined)

// Compile the settings page while the app idles, not when settings opens. Import `onIdle` from `@opencode/plugin/gui/builtin`.
const Page = lazy(() => import("./page"))
onCleanup(onIdle(() => void Page.preload()))
```

Pairing's shipping page reads through its state machine's driver, not `createLatest`, because a read can retry, time out and race a change of the same setting. Each read or change is an attempt of one generation of main: the driver passes the attempt's abort signal directly to the Ipc method, and every outcome, a timeout included, goes back to the machine, which ignores answers for an attempt it no longer runs. A new generation reads again:

<!-- source: src/pairing/page.tsx#runScreen -->

```tsx
// Reads or changes the display sleep setting through the generation that asked for it. `screenActive` has no input,
// so its options are its only argument. The attempt's signal ends either call at its timeout, or when the page or
// that generation goes away.
const runScreen = (effect: Extract<PairingEffect, { type: "read-screen" | "set-screen" }>) => {
  const attempt = effect.attempt

  const fail = () =>
    dispatch({ type: effect.type === "read-screen" ? "screen.read.failed" : "screen.change.failed", attempt })

  const live = main()

  if (live?.generation !== effect.generation) return fail()

  const signal = start(attempt, effect.timeoutMs, fail)

  if (effect.type === "read-screen")
    return void live.value
      .screenActive({ signal })
      .then((enabled) => dispatch({ type: "screen.read.succeeded", attempt, enabled }), fail)

  void live.value
    .setScreenActive(effect.enabled, { signal })
    .then(() => dispatch({ type: "screen.change.succeeded", attempt }), fail)
}
```

## Catalog

Each line links to the file whose TSDoc covers every field.

A plugin bundle cannot require `@opencode/ui`, so it renders the app's buttons, menus, menu rows, dialog frame, fields, selects, settings pages and rows, Markdown, code and icons with the `ctx.ui` components. Built-ins use them too where they need nothing more, such as the settings rows of pairing, updates and review.

### Icons

Every SDK icon field (`SettingsPage.icon`, `ComposerPillView.icon`, `ComposerNote.icon`, `ToastOptions.icon`, …) and `ctx.ui.Icon` takes an `IconName`. Any other string fails to compile.

| Name             | What it is                                                              | Where it comes from                               |
| ---------------- | ----------------------------------------------------------------------- | ------------------------------------------------- |
| `AppIconName`    | One of the app's own icons, such as `"folder"`                          | The app's icon catalog                            |
| `PluginIconName` | One of your plugin's own icons, stored and sent as `<plugin id>:<name>` | `ctx.icons.name`, for an icon the plugin declared |

- **The app's icons.** `AppIconName` lists the names of the app's icon catalog (`@opencode/ui/icons/catalog`), which `bun run generate` in `packages/plugin` copies into `packages/plugin/src/gui/icon-name.ts`. `src/icon-name.typecheck.ts` fails the typecheck when the two drift.
- **Your own icons.** Artwork that only your plugin shows stays out of the app's catalog. Keep each SVG file in the plugin's folder, declare it in `Plugin.define({ icons })` with a `?raw` import, and read its name from `ctx.icons`. The host registers the artwork before setup and withdraws it with the plugin. A value that is not an SVG document fails the plugin when it starts.
- **Draw for the host.** The document's `viewBox` frames the drawing, and the host scales it to the place that shows it: draw on the app's 16px grid. Draw with `currentColor`, so the icon takes the color of that place, such as a pill's `tone` or a menu row's muted icon color.
- **Motion.** A drawing may move with SVG animation elements (`animate`, `animateTransform`). Every place that shows the icon moves in step, and the animation goes on while the host renders that place again, for example when a pill's `show` runs again. Under the user's reduced motion setting the host holds every icon on its first frame, so make that frame the resting drawing. An icon that no place shows costs nothing.
- **Stored names.** A name is a plain string. A composer note or quote keeps it with the draft and the sent message, and a closed tab keeps it in the session's layout. While the plugin that declared the icon is not active, the icon draws nothing and keeps its size.
- **In the app.** `Icon` from `@opencode/ui/icon` draws a plugin's icon by the same name, so every part of the app that takes an icon name shows it. App code with artwork of its own registers it with `registerIcons` from `@opencode/ui/icons/registry`.

The goal plugin declares the glyphs of its composer pill, one for each goal status. The active one moves:

<!-- source: src/goal/index.ts -->

```ts
import { Plugin } from "@opencode/plugin/gui"
import en from "./i18n/en"
import active from "./icons/active.svg?raw"
import complete from "./icons/complete.svg?raw"
import paused from "./icons/paused.svg?raw"

// The pill's glyph of each goal status. Each is framed to its 14px ring, the size of a pill's icon, so it draws at
// full size there.
export default Plugin.define({ icons: { active, paused, complete }, i18n: { en } })
```

Its pill then names the glyph of the goal's status, and the host colors it by `tone`:

<!-- source: src/goal/renderer.tsx#status -->

```ts
// The pill and the popover's status line of each goal status. The pill shows the plugin's own glyphs: the host
// colors a paused and a reached goal by `tone`, and the active glyph carries the accent color itself.
const status = {
  active: { label: "active", status: "statusActive", icon: ctx.icons.active, tone: undefined },
  paused: { label: "paused", status: "statusPaused", icon: ctx.icons.paused, tone: "warning" },
  complete: { label: "reached", status: "statusFinished", icon: ctx.icons.complete, tone: "success" },
} as const
```

### Registries

| Registry                                             | Process | What an item is                                                                                                                                                                                                                                                                     |
| ---------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`Command`](../plugin/src/gui/registries.ts)         | window  | A palette command with an optional keybind and slash command                                                                                                                                                                                                                        |
| [`MenuItem`](../plugin/src/gui/registries.ts)        | window  | An item of a host menu: the side panel + menu, Add server, a server row                                                                                                                                                                                                             |
| [`Panel`](../plugin/src/gui/registries.ts)           | window  | Tabs in the session's side region, or on a draft with `newSession`                                                                                                                                                                                                                  |
| [`SettingsPage`](../plugin/src/gui/registries.ts)    | window  | A settings page, a section on a host page, or rows in a host section                                                                                                                                                                                                                |
| [`Server`](../plugin/src/gui/registries.ts)          | window  | A source of servers, such as SSH hosts                                                                                                                                                                                                                                              |
| [`LinkHandler`](../plugin/src/gui/registries.ts)     | window  | Opens local links, such as file paths in messages, and says whether their target exists                                                                                                                                                                                             |
| [`TitlebarItem`](../plugin/src/gui/registries.ts)    | window  | A pill in the titlebar or the tabs footer; `sessionOnly` shows it only in a routed conversation, `page` opens one of your pages                                                                                                                                                     |
| [`Page`](../plugin/src/gui/registries.ts)            | window  | A full page in the app's main area, opened from a `TitlebarItem` with `page`                                                                                                                                                                                                        |
| [`ComposerPill`](../plugin/src/gui/registries.ts)    | window  | A pill in the row above a session's composer, optionally opening a menu of rows or a popover of your own content                                                                                                                                                                    |
| [`CodeBlock`](../plugin/src/gui/registries.ts)       | window  | Your UI in place of the highlighted code of complete fenced code blocks of the languages you list, such as a diagram or a table                                                                                                                                                     |
| [`CodeBlockAction`](../plugin/src/gui/registries.ts) | window  | A button beside the Copy button of complete fenced code blocks of the languages you list, such as "Run in terminal"                                                                                                                                                                 |
| [`Slot`](../plugin/src/gui/registries.ts)            | window  | Content for `window.bottom`, `session.header`, `session.location.menu`, `session.panel.end`; built-ins also fill `session.location.workspace`, `session.location.branch.menu`, `session.location.path.menu`, `session.panel.new` and `session.panel.new.list` through `BuiltinSlot` |
| [`Style`](../plugin/src/gui/registries.ts)           | window  | CSS imported with `?inline`                                                                                                                                                                                                                                                         |
| [`Theme`](../plugin/src/gui/registries.ts)           | window  | A color theme in the app's theme file format, listed in Settings › Appearance › Theme                                                                                                                                                                                               |
| [`MenubarItem`](../plugin/src/gui/main.ts)           | main    | An item of the native app menu                                                                                                                                                                                                                                                      |

`session.location.menu` contributes items after the project menu's location details. It receives the owning `screen`,
the live `session`, and `shown`; keep data subscriptions active only while `shown` is true. Loading headers without an
owning screen show the host's location details without this slot. Render its rows with `ctx.ui.MenuItem`,
`ctx.ui.MenuSub`, `ctx.ui.MenuGroup` and `ctx.ui.MenuSeparator`, so they navigate and close like the host's rows.

`session.location.branch.menu` (built-ins only, through `BuiltinSlot`) contributes items after Copy branch name in
the branch submenu, with the same `screen`, live `session`, and project-menu `shown` context. It renders only when a
branch name and owning screen are available. Use it for actions on the branch's working directory, such as opening
an integrated terminal.

`session.location.path.menu` (built-ins only, through `BuiltinSlot`) contributes items after the host's copy and
reveal actions in the session directory's path submenu. It receives the same session context and renders only with
an owning screen. Use it for external-app actions on `session.directory` without duplicating the host's file-manager
action.

`session.location.workspace` (built-ins only, through `BuiltinSlot`) replaces the current location row with the same
session context plus its `label` and `icon`; one contribution owns it. Without a contribution, the host keeps its
static location row. Use it to attach location actions directly
to the displayed repository or worktree instead of adding a second menu item.

### Host APIs

| Property                     | Type ([window](../plugin/src/gui/host-apis.ts), [main](../plugin/src/gui/main.ts)) | What it does                                                     |
| ---------------------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `ctx.layout`                 | `Layout`                                                                           | Side panel tabs, scroll offsets, settings, open project          |
| `ctx.sessions`               | `Sessions`                                                                         | Sessions of open tabs, and the mounted `MountedSession`          |
| `ctx.screen`                 | `Screen`                                                                           | Session screen files, comments, composer text, parts and model   |
| `ctx.storage`                | `Storage`                                                                          | Stores for keys known only at runtime, and window memory         |
| `ctx.system`                 | `System`                                                                           | Clipboard, saving files, `openExternal`                          |
| `ctx.desktop`                | `Desktop \| undefined`                                                             | Desktop-only: reveal, launch, installed, zoom, pick files        |
| `ctx.dialogs`                | `Dialogs`                                                                          | `open`, `confirm`, `alert`, `prompt`, `select`; close with owner |
| `ctx.toast`                  | `Toasts`                                                                           | Toasts that close when the plugin goes away                      |
| `ctx.tabs`                   | `Tabs`                                                                             | The shell's tab strip: list, open, show, move and close tabs     |
| `ctx.attention`              | `Attention`                                                                        | System notifications and sounds, per the user's settings         |
| `ctx.commands`               | `Commands`                                                                         | Runs a published or app command, as the palette does             |
| `ctx.links`                  | `Links`                                                                            | Opens a local link, or checks it exists, with the best handler   |
| `ctx.embeds`                 | `Embeds`                                                                           | Shows a web page the main entry created                          |
| `ctx.ui`                     | `Ui`                                                                               | Icons, buttons, menu rows, dialog frame, fields, settings rows   |
| `ctx.app`                    | `App`                                                                              | Version, channel, platform, packaged                             |
| `ctx.locale`                 | `Locale`                                                                           | Locale and writing direction                                     |
| `ctx.appearance`             | `Appearance`                                                                       | The user's mono font, and the light or dark scheme               |
| `ctx.router`                 | `Router`                                                                           | The route path, and whether it is changing                       |
| `ctx.keybinds`               | `Keybinds`                                                                         | Display and matching of command keybinds                         |
| `ctx.servers`                | `Servers`                                                                          | The servers the app lists, and each one's live `ServerRef`       |
| `ctx.workspaces`             | `Workspaces`                                                                       | `on("remove", …)` when a workspace is removed                    |
| `ctx.signal` (main)          | `AbortSignal`                                                                      | Aborts when the instance goes away                               |
| `ctx.onCleanup` (main)       | `(fn) => void`                                                                     | Runs `fn` when the instance goes away                            |
| `ctx.storage` (main)         | `Storage`                                                                          | Synchronous storage, the same `Persisted` shape                  |
| `ctx.log` (main)             | `Log`                                                                              | The desktop log file                                             |
| `ctx.app` (main)             | `App`                                                                              | The same shape; `platform` is `"desktop"`                        |
| `ctx.serverEndpoints` (main) | `ServerEndpoints`                                                                  | URL and credentials of a server the windows use                  |
| `ctx.windows` (main)         | `Windows`                                                                          | The app's main windows                                           |
| `ctx.embeds` (main)          | `Embeds`                                                                           | `create(view, window)` places a web page                         |
| `ctx.cli` (main)             | `Cli`                                                                              | The opencode CLI the app runs                                    |

### Contracts

The contracts `file`, `review` and `browser` publish with the SDK as `@opencode/plugin/gui/<name>`. Read one with `ctx.use`.

The desktop `Browser` contract (`@opencode/plugin/gui/browser`) can return a handle to a new tab in the session on screen:
`const id = await browser.experimental.open(session, url)`, then `await browser.experimental.close(id)` from the same
plugin instance. Experimental: may change without compatibility guarantees. `experimental.open` resolves once the tab
exists, also while its page still loads or after its load failed, which the tab itself shows; it rejects, and leaves no
tab, when the address opened no page. The branded handle survives a session rebind.
It ends with the plugin instance or the window, when the person clicks or types in the tab or runs a command on it, and
when the agent uses the tab. `close` returns true only for a tab closed now; a page that asks "Leave site?" stays open.
`open(session, url)` stays fire-and-forget.

### Built-in only

`@opencode/plugin/gui/builtin` holds what only the built-ins use. It is never published and is not in the modules a plugin bundle may require; a public SDK module never imports it.

| Export                                                  | What it adds                                                                                     |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `onIdle(fn)`                                            | Runs work while the main thread is idle, e.g. a lazy chunk's preload                             |
| `BuiltinPanel`, `BuiltinPanelTab`                       | `legacy` stored keys of a panel; `first` and stable `dom` ids of a tab                           |
| `BuiltinCommand`                                        | `follows`: share another command's shortcut inside `scope`                                       |
| `BuiltinAppLink`                                        | Review a person's activation of an application link in the desktop conversation                  |
| `BuiltinPromptGate`                                     | Work the host waits for, for at most one second, before it sends a prompt or a command           |
| `BuiltinStore`, `BuiltinStoreFrom`                      | Window stores imported from parts of the app's own keys                                          |
| `builtinContext(ctx)`                                   | `ctx.desktop.forceFocus`, `ctx.locale.setDirection`, `ctx.provideFor` for per-consumer contracts |
| `builtinMainContext(ctx)`, `MainStoreFrom`, `Lifecycle` | Main stores imported from settings files or other namespaces, and `lifecycle.restart(handoff)`   |
| `builtinCatalog(catalog)`, `BuiltinCatalog`             | Locales other than English as loaders, loaded when the user picks the locale                     |

Each registry token has the same id as the public one, so the host reads every item through it. The host builds every context with the built-in members; `builtinContext` and `builtinMainContext` only type them. A plugin bundle's catalog holds every locale inline, and the host rejects a bundle whose catalog has a loader.

```ts
i18n: builtinCatalog({ en, de: () => import("./i18n/de") }),
```

## Ipc: main ↔ window

An `Ipc` is the typed contract between a plugin's main entry and its windows. Its schemas encode every value that crosses the bridge.

```mermaid
sequenceDiagram
  participant W as updater window (ctx.main(Updater))
  participant B as bridge
  participant M as updater main (ctx.provide)
  W->>B: subscribe
  B->>M: state(window)
  M-->>W: available + state snapshot
  W->>B: check(), input encoded
  B->>M: decoded input, Caller { window, signal }
  M->>M: the state moves to "checking", provider.changed()
  M-->>W: state push (an event always wins over an older snapshot)
  M-->>W: reply, output encoded
  M-->>W: emit("check", null, window): the app menu asks this window to check
```

- Define it in `contract.ts`. Its id is your plugin id, or `<id>.<name>`. A method without an input schema takes only optional call options: `pairing.screenActive({ signal })`, never an `undefined` placeholder.
- The main entry provides it with `ctx.provide`. The plugin's own windows call it with `ctx.main(Ipc)`: a call waits while main starts, and rejects once main cannot answer. Another plugin follows it with `ctx.use(Ipc)`, a `Live` accessor.
- On the web there is no main process: `ctx.use` reads the Ipc as `inactive`, and every `ctx.main` call rejects.
- Import a token's schemas only where they are needed: a chunk that loads with the first session can import the full token and call `ctx.main` there, so no schemas load at startup.

## Live and failure handling

`ctx.use(token)()` returns `Live<T>`, one object per provider transition. A provider that restarts is `pending` until it is back.

| Status                   | When                                                                     | What the user must see                    |
| ------------------------ | ------------------------------------------------------------------------ | ----------------------------------------- |
| `pending`                | The provider has not started, e.g. main is not up yet                    | A loading state, or nothing to click      |
| `active`                 | `value` is the contract or client; `generation` counts activations       | The feature                               |
| `inactive`, `"disabled"` | Turned off, not composed, or not on this platform (every Ipc on the web) | An unavailable state, never a dead button |
| `inactive`, `"failed"`   | Its setup threw                                                          | An unavailable state                      |

- Offer an action only while it can answer, or let it answer with an unavailable state. Never a silent `return`, never an endless spinner.
- `createKeyed` runs once per active generation. What the run registers ends with that generation. `otherwise` runs while there is none.
- An Ipc that goes away is a suspension, not a failure: keep what the user had and resume when it returns. No retry timer.
- An Ipc call can reject while the event that explains it is still in flight. When main reports an outcome as an event, let the event decide.
- A contribution that throws renders nothing and records the error. The rest of the window keeps working.

The updater's actions branch on the state its main entry pushes and still answer while main is missing:

<!-- source: src/updater/renderer.tsx#act -->

```tsx
// Main missing (not loaded yet, failed, or not on this platform) answers that nothing can check or install.
const act = (name: "check" | "install") =>
  dispatchWindow({ type: "action.requested", action: name, available: state() !== undefined })
```

The pairing settings page requests invitations through main. Its phone access and display settings render only while main is active, so the page never offers a switch that cannot answer:

<!-- source: src/pairing/page.tsx#main -->

```tsx
// Main owns the outbound connection, invitations and the display setting.
const main = () => {
  const live = props.pairing()

  return live.status === "active" ? live : undefined
}
```

## Stored state

Desktop windows load storage over IPC; the web reads it synchronously. A read before load passes every web test and still breaks desktop, so declare your stores.

| Kind                                    | Value                                                           | Loads                         |
| --------------------------------------- | --------------------------------------------------------------- | ----------------------------- |
| `Store.global(schema, initial, from?)`  | window `ctx.stores.name.value`: never undefined                 | Before setup                  |
| `Store.session(schema, initial, from?)` | window `ctx.stores.name(session).value`: undefined until loaded | When the session mounts       |
| `ctx.storage.store(key, options)`       | window `value`: undefined until loaded                          | When opened; for runtime keys |
| main `ctx.storage.store(key, options)`  | `value`: always defined                                         | Synchronously                 |

A public `from` names older keys of the same storage. Built-ins also import parts of the app's own keys, which they replaced: `BuiltinStore.global` and `BuiltinStore.session` from `@opencode/plugin/gui/builtin` take `{ key, sessions?, pick }`, and `builtinMainContext(ctx).storage` takes main's older homes.

Review imports one session's slice of an app key that holds every session:

<!-- source: src/review/index.ts#session -->

```ts
// The mode, selected file and open files of each session.
session: BuiltinStore.session(
  SessionState,
  { open: [] },
  {
    key: "layout",
    sessions: "sessionView",
    // An entry that holds only other fields, such as its scroll, holds no review state.
    pick: (entry: { reviewMode?: unknown; reviewFile?: unknown; reviewOpen?: unknown } | undefined) =>
      entry && [entry.reviewMode, entry.reviewFile, entry.reviewOpen].some((field) => field !== undefined)
        ? { mode: entry.reviewMode, file: entry.reviewFile, open: entry.reviewOpen }
        : undefined,
  },
),
```

SSH keeps a main store, imported from a key of the desktop settings file. `{ state: [namespace, key] }` names a key of another main storage namespace instead, and `file` another settings file:

<!-- source: src/ssh/main.ts#saved -->

```ts
// The saved hosts; stored before in the desktop settings file.
const saved = builtinMainContext(ctx).storage.store("servers", {
  schema: Schema.Array(SshConfig),
  initial: [],
  from: { settings: "ssh.servers" },
})
```

- Keys live in your namespace: `plugin.<id>.<name>` in the window, the store's name under `plugin.<id>` in main. The host first imports each built-in store once from its earlier `extension.` key by itself, so do not list that key in `from`. Other plugins never stored values there.
- `from` imports an older value once, while the store holds none. A list names older homes, newest first. With `pick`, the older key stays for its other owners; a pick returns undefined when that key holds none of its fields, never an object of undefined fields, so the next home is read.
- `update(mutate)` edits a deep-mutable draft and must return nothing or `undefined`. Returning the next value is a compile error and throws at runtime in both processes; use `set(next)` to replace the complete value, including main primitives and lists. Plain `Schema.Struct` fields work without `mutableKey`. Window calls wait for load and apply in call order with each other; main writes reach disk immediately. Runtime-key stores have the same contract.
- `Storage.remove(key, { from })` reads as `initial` again and never imports `from` again.
- Renaming a built-in that has shipped moves three things: stored keys (`from`), command ids (the keybind rename map in `packages/app/src/settings/keybinds/migration.ts`), and panel keys (`BuiltinPanel.legacy`). Never drop user data. The enable setting starts again under the new id.

A built-in always runs, whatever setting is saved under its id, so Extensions › Plugins does not list it, unless it failed: then its row shows the error and Reload, without a switch. For any other plugin, the setting saved under its id wins; with none, the plugin is enabled. A plugin from the config whose `os` leaves out this system never runs; Extensions › Plugins keeps its row, without a switch, with "Not available on this system." Both desktop hosts use this rule (`pluginEnabled`). A failed startup snapshot is unknown, so the window waits for the manager list rather than running disabled plugins.

## Runtime rules

- **Derive, don't sync.** A value computed from other state is a `createMemo` or a plain function. Never an effect that calls a setter.
- **Effects only for external sync.** `createKeyed` syncs with something outside Solid: the DOM, a widget, an embed, an Ipc subscription. Logic a user action causes goes in the handler.
- **Key an object source by its fields.** A `createKeyed` source that builds an object, such as `{ directory, tab }`, is a new key on every read. Pass `equals` to compare the fields that should run it again.
- **The lint bans raw effects.** `createEffect`, `createRenderEffect` and `createComputed` may not be imported in `packages/gui-plugins/src`; the SDK (`packages/plugin/src/gui`) wraps them. An escape hatch needs an `oxlint-disable` comment with a reason.
- **Suspense only on first load.** Wrap each `lazy()` component in its own `<Suspense>`, read async data through `.latest` or `createLatest`, and never read a refetching resource in render: it blanks the nearest boundary.
- **Stable objects.** Return the same object from `Panel.list` and reactive contributions while nothing changed, so the host never remounts.
- **No timeline work.** `session.header` is the only timeline surface, besides `CodeBlock` and `CodeBlockAction` content, which the host renders only for a complete fenced block of a language you list.
- **No module state.** Keep state inside setup; module state survives a reload and leaks across windows.

## Testing

| Gate                    | Where                                                                                                                                           | Catches                                                                                                                                                |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| SDK compile checks      | [`plugin/src/gui/context.typecheck.ts`](../plugin/src/gui/context.typecheck.ts), [`plugin.typecheck.ts`](../plugin/src/gui/plugin.typecheck.ts) | Async window setups, readonly drafts, panel and slot inputs, no-input Ipc options, declared store types, icon names only from the catalog or ctx.icons |
| Registry compile checks | [`plugin/src/gui/registries.typecheck.ts`](../plugin/src/gui/registries.typecheck.ts)                                                           | A `MenuItem` field its menu ignores                                                                                                                    |
| Graph matrix            | `packages/app/component-tests/plugin-graph.spec.ts`                                                                                             | A built-in that fails when another built-in is disabled                                                                                                |
| Keeper suites           | `packages/app/e2e/regression/`                                                                                                                  | What the user sees, per product area                                                                                                                   |
| Unit tests              | `*.test.ts` beside the code                                                                                                                     | Pure logic with a contract: paths, migrations, protocols                                                                                               |
| Lint gate               | `bun run lint` (oxlint, ast-grep, `script/sdk-docs.ts`); `bun run lint:changed`                                                                 | Raw effects, app imports, module state, undocumented SDK, a guide block that differs from its shipping source                                          |

- Test a main entry through its `Ipc` contract with real inputs, not Electron mocks.
- The hosts own their contracts: main storage in `packages/desktop/src/main/plugin/storage.test.ts`, the real window host in `packages/app/component-tests/plugin-host.spec.ts`. A plugin does not test them again.
- Drive the race the user hits: a reload during async work, a store that loads late, an Ipc that goes away and returns.

## Build your first plugin

Pairing connects a phone to this computer through a self-hosted relay. The main entry owns the outgoing connection and the display sleep blocker. The window adds a settings page and a command. It asks main for a single-use invitation, which it shows as a QR code or copies as a link. Each block below is its shipping source.

1. **Define the contract.** `contract.ts` holds the tokens other code may import, here the Ipc between pairing's main and window entries. It exposes phone access, invitations and the display sleep blocker. Turning remote access on registers the computer's device key first when it has none, and can fail for the reason the relay gives (for example a full network or open self-registration turned off), so its result carries the reason, and main reports a credential the relay revoked as an event. A redemption no longer grants at once either: main tells the windows about each pairing request (`pairRequest`) and how it ended (`pairEnded`), and the windows answer through `approvePairing` and `rejectPairing`. The schemas type both sides and encode every value.

<!-- source: src/pairing/contract.ts -->

```ts
import { Schema } from "effect"
import { Ipc } from "@opencode/plugin/gui"

/**
 * Why turning phone access on could not complete. Each reason has its own retry or guidance copy in the page:
 * - `network`: the relay could not be reached at all.
 * - `rate-limited`: the relay's open enrollment is throttled for this computer; trying again later works.
 * - `device-limit`: the network already holds as many computers as the relay allows; an administrator must free one.
 * - `enroll-disabled`: the relay's open self-registration is off; an administrator must issue a device code.
 * - `revoked`: the relay no longer accepts this computer's device credential; an administrator must issue a new one.
 * - `relay-unavailable`: the relay is reachable but did not serve the computer.
 */
export const RemoteFailure = Schema.Union([
  Schema.Literal("network"),
  Schema.Literal("rate-limited"),
  Schema.Literal("device-limit"),
  Schema.Literal("enroll-disabled"),
  Schema.Literal("revoked"),
  Schema.Literal("relay-unavailable"),
])

/** The registration or credential failure itself; see `RemoteFailure`. */
export type RemoteFailure = typeof RemoteFailure.Type

/** The result of turning remote access on: the connection started, or the reason it could not. */
export const RemoteResult = Schema.Union([Schema.Literal("ok"), Schema.Struct({ failed: RemoteFailure })])

/** One short-lived invitation, or why main could not register this computer to ask for one. */
export const Invitation = Schema.Union([
  Schema.Struct({ code: Schema.String, expires_in: Schema.Number }),
  Schema.Struct({ failed: RemoteFailure }),
])

/** How a pending pairing request ended once the computer decided it. */
export const PairOutcome = Schema.Union([
  Schema.Literal("approved"),
  Schema.Literal("rejected"),
  Schema.Literal("expired"),
])

/** The outcome itself; see `PairOutcome`. */
export type PairOutcome = typeof PairOutcome.Type

/** The window receives one-time phone invitations. Only main holds the device key and calls the local server. */
export const Pairing = Ipc.define({
  id: "pairing",
  methods: {
    /** Whether this computer is configured to connect to the phone relay. */
    remote: { output: Schema.Boolean },
    /**
     * Starts or stops this desktop's outbound relay connection, then waits for it. A computer without a working
     * credential registers one with the relay's open enrollment first; the result names the failure when the relay
     * refuses it, and a revoked credential is never replaced by itself.
     */
    setRemote: { input: Schema.Boolean, output: RemoteResult },
    /** The phone site's base URL while this computer is online, otherwise an empty string. */
    address: { output: Schema.String },
    /** One short-lived invitation for this computer, which its owner confirms from the phone side. */
    invite: { output: Invitation },
    /** Approve one pending pairing request; answers with how the relay settled it. */
    approvePairing: { input: Schema.Struct({ id: Schema.String }), output: PairOutcome },
    /** Refuse one pending pairing request; answers with how the relay settled it. */
    rejectPairing: { input: Schema.Struct({ id: Schema.String }), output: PairOutcome },
    /** The individual relay grants that can access this computer. */
    visitors: {
      output: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          name: Schema.optional(Schema.String),
          kind: Schema.optional(Schema.String),
        }),
      ),
    },
    /** Revoke one grant; false means it was already absent. */
    revokeVisitor: { input: Schema.String, output: Schema.Boolean },
    /** Whether main holds the display sleep blocker. */
    screenActive: { output: Schema.Boolean },
    /** Holds or releases the display sleep blocker, and remembers the choice. */
    setScreenActive: { input: Schema.Boolean },
  },
  events: {
    /**
     * The relay rejected this computer's device credential and dropped the connection. Windows show the revoked
     * guidance; a new credential comes from the relay administrator, not from another attempt.
     */
    revoked: Schema.Null,
    /** A visitor redeemed an invitation and waits for this computer to approve or refuse the pairing. */
    pairRequest: Schema.Struct({
      id: Schema.String,
      name: Schema.optional(Schema.String),
      kind: Schema.optional(Schema.String),
      expiresIn: Schema.Number,
    }),
    /** A pending pairing request ended without this window deciding it: its approval window or invitation ran out. */
    pairEnded: Schema.Struct({ id: Schema.String, outcome: PairOutcome }),
  },
})

/** Paired computers stay listed when offline. The relay grant never crosses IPC. */
export const Computer = Schema.Struct({ id: Schema.String, name: Schema.String })

export const Computers = Ipc.define({
  id: "pairing.computers",
  state: Schema.Struct({
    devices: Schema.Array(Computer),
    endpoint: Schema.optional(Schema.Struct({ url: Schema.String, password: Schema.String })),
  }),
  methods: {
    join: { input: Schema.NonEmptyString },
    remove: { input: Schema.NonEmptyString },
    refresh: {},
  },
})
```

2. **Write the definition.** Pairing declares its copy, the icon of its settings page, and the names this computer gives its devices: its Ipc is provided at runtime, and its connection state lives in main.

<!-- source: src/pairing/index.ts -->

```ts
import { Plugin, Store } from "@opencode/plugin/gui"
import { builtinCatalog } from "@opencode/plugin/gui/builtin"
import en from "./i18n/en"
import pair from "./icons/pair.svg?raw"
import { VisitorNames } from "./visitor-names"

export default Plugin.define({
  icons: { pair },
  stores: {
    visitorNames: Store.global(VisitorNames, { names: {} }),
    computerNames: Store.global(VisitorNames, { names: {} }),
  },
  i18n: builtinCatalog({ en, zh: () => import("./i18n/zh") }),
})
```

3. **Provide it from main.** Main reads the display preference synchronously and imports its previous value once through `builtinMainContext`. The relay connector resolves the current local endpoint through `ctx.serverEndpoints` for each request. The enrollment key stays on this computer. When the key file is missing or malformed, main registers one through the relay's open enrollment and `setRemote` answers with the failure reason if the relay refuses; a key the relay revoked is never replaced by itself, and an administrator must issue a new one. Pairing requests queue here, one confirmation at a time: main emits each to the windows, settles it on the window's decision or when the hub ends it, and ends them all when the connection drops or the credential is revoked. `ctx.onCleanup` disconnects the relay and releases the display blocker.

<!-- source: src/pairing/main.ts -->

```ts
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir, hostname } from "node:os"
import { dirname, join } from "node:path"
import { powerSaveBlocker, safeStorage } from "electron"
import { Schema } from "effect"
import { builtinMainContext } from "@opencode/plugin/gui/builtin"
import type { Plugin } from "@opencode/plugin/gui/main"
import type { RemoteFailure } from "./contract"
import { Computer, Computers, Pairing } from "./contract"
import { computerConnections } from "./computers"
import { ensureDeviceKey } from "./enroll"
import { phoneRelay, type PairOutcome, type PairRequest } from "./phone-relay"

const KEY_FILE = join(homedir(), ".local", "share", "opencode-phone", "device.key")

const KEY = /^[a-zA-Z0-9_-]{43}$/

/** The connection gets its window before the page's own change timeout ends the attempt. */
const CONNECT_TIMEOUT_MS = 8_000

const setup: Plugin.MainSetup = (ctx) => {
  const stored = builtinMainContext(ctx).storage.store("keepScreenActive", {
    schema: Schema.Boolean,
    initial: false,
    from: { state: ["opencode.settings", "keepScreenActive"] },
  })

  const enabled = ctx.storage.store("phoneRelay", { schema: Schema.Boolean, initial: false })

  const entry = "https://agent.jeffrey-hub-private.com/opencode/"

  // The hub turned this credential away; a replacement comes from the relay administrator, not from registering again.
  let revoked = false

  // Pairing requests wait here until this computer decides them: one confirmation shows at a time, the rest queue.
  let open: PairRequest | undefined
  const waiting: PairRequest[] = []

  /** Shows the next queued request, once none is open. */
  function askNext() {
    if (open || waiting.length === 0) return

    open = waiting.shift()!
    pairingProvider.emit("pairRequest", open)
  }

  /** Ends the tracked request everywhere it shows: the windows close on the event, and the next one may ask. */
  function settle(id: string, outcome: PairOutcome) {
    if (open?.id !== id) return

    open = undefined
    pairingProvider.emit("pairEnded", { id, outcome })
    askNext()
  }

  /** A connection loss or a revoked credential ends every request; its visitor reads the expiry and may ask again. */
  function endAll(outcome: PairOutcome) {
    waiting.splice(0)

    if (open) settle(open.id, outcome)
  }

  /** One decision on the open request: the hub settles it through this device's socket, and the relay answers. */
  async function decide(id: string, approve: boolean): Promise<PairOutcome> {
    if (open?.id !== id) return "expired"

    const outcome = approve ? await relay.approvePair(id) : await relay.rejectPair(id)
    settle(id, outcome)

    return outcome
  }

  const relay = phoneRelay({
    entry,
    key: () => readFileSync(KEY_FILE, "utf8").trim(),
    endpoint: () => ctx.serverEndpoints.get("sidecar"),
    onRevoked: () => {
      revoked = true
      pairingProvider.emit("revoked", null)
      endAll("expired")
    },
    onPairRequest(request) {
      waiting.push(request)
      askNext()
    },
    onPairEnded(id, outcome) {
      // The hub ended a request this computer never decided: drop a queued one, or settle the open one.
      const at = waiting.findIndex((request) => request.id === id)

      if (at >= 0) waiting.splice(at, 1)
      else settle(id, outcome)
    },
    onOffline() {
      endAll("expired")
    },
  })

  const grant = ctx.storage.store("visitor", { schema: Schema.String, initial: "" })
  const saved = ctx.storage.store("computers", { schema: Schema.Array(Computer), initial: [] })

  const connections = computerConnections({
    entry,
    name: hostname(),
    signal: ctx.signal,
    read: () => (grant.value ? safeStorage.decryptString(Buffer.from(grant.value, "base64")) : ""),
    write: (value) => grant.set(safeStorage.encryptString(value).toString("base64")),
    devices: () => saved.value,
    save: (devices) => saved.set(devices),
    changed: () => provider.changed(),
  })

  const provider = ctx.provide(Computers, {
    state: connections.state,
    join: (link, caller) => connections.join(link, caller.signal),
    remove: (id, caller) => connections.remove(id, caller.signal),
    refresh: (_, caller) => connections.refresh(caller.signal),
  })

  if (grant.value) void connections.refresh(ctx.signal).catch(() => undefined)

  function storedKey() {
    if (!existsSync(KEY_FILE)) return undefined

    const key = readFileSync(KEY_FILE, "utf8").trim()

    return KEY.test(key) ? key : undefined
  }

  function saveKey(code: string) {
    mkdirSync(dirname(KEY_FILE), { recursive: true })
    writeFileSync(KEY_FILE, code)
    // The key belongs to this installation; keep it owner-only.
    chmodSync(KEY_FILE, 0o600)
  }

  /**
   * The relay needs a credential this installation can use. A missing or malformed key file registers a new one
   * through the relay's open enrollment, which the governed refusals may still turn down; a key the hub rejected
   * fails as revoked until an administrator issues a new one. The connection still starts and waits, so turning
   * remote access on answers with the reason it failed instead of leaving the page to poll a socket that will never
   * connect.
   */
  async function connect(signal: AbortSignal): Promise<RemoteFailure | undefined> {
    signal.throwIfAborted()

    const failed = await ensureDeviceKey({ entry, name: hostname(), stored: storedKey, save: saveKey, signal })

    if (failed) return failed
    // A rejected key may have been replaced by hand since; the connection tries it and reports the truth.
    revoked = false

    if (!relay.start()) return "relay-unavailable"

    try {
      await relay.waitConnected(AbortSignal.any([signal, AbortSignal.timeout(CONNECT_TIMEOUT_MS)]))

      return undefined
    } catch {
      return revoked ? "revoked" : "relay-unavailable"
    }
  }

  // One registration and connection at a time, so two windows turning remote access on share one attempt.
  let ensuring: Promise<RemoteFailure | undefined> | undefined

  function ensureRelay(signal: AbortSignal) {
    const request = (ensuring ?? Promise.resolve()).then(() => connect(signal))
    ensuring = request.catch(() => undefined)

    return request
  }

  let blocker: number | undefined
  const screenActive = () => blocker !== undefined && powerSaveBlocker.isStarted(blocker)

  function screen(active: boolean) {
    if (active && !screenActive()) blocker = powerSaveBlocker.start("prevent-display-sleep")

    if (!active && blocker !== undefined) {
      if (screenActive()) powerSaveBlocker.stop(blocker)
      blocker = undefined
    }
  }

  ctx.onCleanup(() => {
    relay.disconnect()
    screen(false)
  })
  screen(stored.value)

  // The device key belongs to this installation, not to the app preferences restored from another computer.
  if (enabled.value && !relay.start()) enabled.set(false)

  const pairingProvider = ctx.provide(Pairing, {
    remote: () => enabled.value,
    setRemote: async (active, caller) => {
      if (!active) {
        relay.disconnect()
        enabled.set(false)

        return "ok"
      }

      const failed = await ensureRelay(caller.signal)

      if (failed) return { failed }

      enabled.set(true)

      return "ok"
    },
    address: relay.address,
    invite: async (_, caller) => {
      const failed = await ensureRelay(caller.signal)

      if (failed) return { failed }

      return relay.invite(caller.signal)
    },
    approvePairing: ({ id }) => decide(id, true),
    rejectPairing: ({ id }) => decide(id, false),
    visitors: relay.visitors,
    revokeVisitor: relay.revokeVisitor,
    screenActive,
    setScreenActive: (active) => {
      screen(active)
      stored.set(active)
    },
  })
}

export default setup
```

4. **Write the window entry.** Pairing exists only on desktop, so setup returns at once on the web. The settings page is heavy, so it loads behind `lazy()` and compiles while the app idles; its search entries are indexed without mounting it. On the desktop, the phone page is pairing's own page (its icon is `ctx.icons.pair`), opened from More → Connect phone as a standalone dialog, while the authorized computers are a section on the Computers and servers page (`page: "servers"`). Both views share one `PairingPage`, which takes a `view` prop. The page receives the desktop's own server, found through `ctx.servers` by `builtin`, and `ctx.use(Pairing)`. The same client's `pairRequest` events open the confirmation dialog through `ctx.dialogs`, one per request, so a redemption waits for the user instead of granting at once. The search entries for remote access and the display setting, like the settings themselves, exist only while main answers (see `main` under [Live and failure handling](#live-and-failure-handling)).

<!-- source: src/pairing/renderer.tsx -->

```tsx
import { createSignal, lazy, onCleanup, Suspense } from "solid-js"
import { Command, createKeyed, MenuItem, SettingsPage, type Plugin } from "@opencode/plugin/gui"
import {
  builtinContext,
  BuiltinServer,
  type BuiltinServerEntry,
  BuiltinSidebarItem,
  onIdle,
} from "@opencode/plugin/gui/builtin"
import { Computers, Pairing } from "./contract"
import type definition from "./index"
import { nextNames, visitorLabel } from "./visitor-names"

const setup: Plugin.Setup<typeof definition> = (ctx) => {
  if (!ctx.desktop) return
  const layout = ctx.layout
  const servers = ctx.servers
  const pairing = ctx.use(Pairing)
  const computers = ctx.use(Computers)
  const desktop = () => builtinContext(ctx).conversationSidebar?.() ?? false

  const client = () => {
    const live = computers()

    return live.status === "active" ? live.value : undefined
  }

  const Page = lazy(() => import("./page"))
  const Join = lazy(() => import("./join"))
  const Approve = lazy(() => import("./approve"))
  const Rename = lazy(() => import("./visitor-rename"))
  // Settings rows are small; load them while idle so settings opens without a blank row.
  onCleanup(onIdle(() => void Page.preload()))

  const endpoint = (id: string) => {
    const state = client()?.state()

    if (!state?.endpoint || !state.devices.some((device) => device.id === id)) return

    return { url: `${state.endpoint.url}/${id}`, password: state.endpoint.password }
  }

  // A computer's kept name lives only on this computer; the relay and the other computer never see it.
  ctx.add(BuiltinServer, () => {
    const state = client()?.state()
    const names = ctx.stores.computerNames.value.names

    return {
      ready: state !== undefined,
      entries: (state?.devices ?? []).map((device): BuiltinServerEntry => {
        const http = endpoint(device.id)

        return {
          id: device.id,
          name: visitorLabel({ id: device.id, name: device.name }, names),
          label: ctx.t("computers.label"),
          state: http ? "ready" : "starting",
          http,
          reconnect: async (signal) => {
            signal.throwIfAborted()
            const current = endpoint(device.id)

            if (!current) throw new Error(ctx.t("pair.unavailable"))

            return current
          },
          remove: async () => {
            const api = client()

            if (!api) throw new Error(ctx.t("pair.unavailable"))
            await api.remove(device.id, { signal: ctx.signal })
            // A removed computer takes its kept name with it.
            ctx.stores.computerNames.set({ names: nextNames(ctx.stores.computerNames.value.names, device.id, undefined) })
          },
          rename: () => {
            const dialog = ctx.dialogs.open(() => (
              <Suspense>
                <Rename
                  id={device.id}
                  deviceName={device.name}
                  store={ctx.stores.computerNames}
                  close={() => dialog.close()}
                />
              </Suspense>
            ))
          },
        }
      }),
    }
  })

  // Withdraw the invitation action and its dialog with the main-process generation.
  createKeyed(
    () => desktop() && client(),
    (api) => {
      ctx.add(
        MenuItem,
        (): MenuItem => ({
          menu: "server.add",
          id: "computer",
          title: ctx.t("computers.add"),
          order: -1,
          run: () => {
            const dialog = ctx.dialogs.open(() => (
              <Suspense>
                <Join client={api} close={() => dialog.close()} />
              </Suspense>
            ))
          },
        }),
      )
    },
  )

  // A visitor redeemed an invitation and waits for this computer: confirm it in a dialog, one request at a time.
  // The listener leaves with the pairing generation's run, so a restarted main re-subscribes to its events.
  const pairingClient = () => {
    const live = pairing()

    return live.status === "active" ? live.value : undefined
  }

  createKeyed(
    () => pairingClient(),
    (api) => {
      api.on("pairRequest", (request) => {
        const dialog = ctx.dialogs.open(() => (
          <Suspense>
            <Approve request={request} client={api} close={() => dialog.close()} />
          </Suspense>
        ))
      })
    },
  )

  // The sidebar's row asks the settings page to show the phone code as soon as it can.
  const [phoneQr, setPhoneQr] = createSignal(false)

  createKeyed(
    () => desktop() && pairingClient(),
    () => {
      ctx.add(BuiltinSidebarItem, () => ({
        title: ctx.t("command.title"),
        icon: ctx.icons.pair,
        run: () => {
          setPhoneQr(true)
          layout.settings("pairing")
        },
      }))
    },
  )

  // Only offer this computer, even when another server is selected in the window.
  const local = () =>
    servers
      .list()
      .map((id) => servers.get(id))
      .find((server) => server?.builtin)

  ctx.add(SettingsPage, {
    id: "pairing",
    icon: ctx.icons.pair,
    get title() {
      return ctx.t("title")
    },
    get entries() {
      const pairingEntry = {
        id: "pairing",
        title: ctx.t("title"),
        keywords: "pair device qr phone remote 扫码 手机 配对",
      }

      // Remote access and the display setting exist only while pairing's main side answers.
      if (pairing().status !== "active") return [pairingEntry]

      return [
        pairingEntry,
        {
          id: "settings-remote-access",
          title: ctx.t("remote.title"),
          description: ctx.t("remote.description"),
          keywords: "phone relay",
        },
        {
          id: "settings-keep-screen-active",
          title: ctx.t("screenActive.title"),
          description: ctx.t("screenActive.description"),
          keywords: "display sleep awake local",
        },
      ]
    },
    render: () => (
      <Suspense>
        <Page
          view="phone"
          server={local}
          pairing={pairing}
          desktop={desktop()}
          phoneQr={phoneQr()}
          onPhoneQr={() => setPhoneQr(false)}
        />
      </Suspense>
    ),
  })

  // The desktop's servers page lists this computer's authorized computers below the connectable servers.
  createKeyed(
    () => desktop(),
    () => {
      ctx.add(SettingsPage, {
        id: "pairing-computers",
        page: "servers",
        get title() {
          return ctx.t("visitors.computers.title")
        },
        render: () => (
          <Suspense>
            <Page view="computers" server={local} pairing={pairing} desktop />
          </Suspense>
        ),
      })
    },
  )

  ctx.add(Command, () => ({
    id: "open",
    title: ctx.t("command.title"),
    group: ctx.t("command.category.server"),
    run: () => layout.settings("pairing"),
  }))
}

export default setup
```

5. **Register it.** A built-in joins both lists under its id, each composed with `compose`. The main list names every built-in, so their ids stay reserved, and adds pairing's main entry:

<!-- source: src/main.ts#builtins -->

```ts
/** Built-in plugins with their main entries, by id. Lists every built-in so their ids stay reserved. */
export const builtins = compose({
  btw,
  debug: { ...debug, mainEntry: () => import("./debug/main") },
  terminal,
  file,
  review,
  details,
  browser: { ...browser, mainEntry: () => import("./browser/main") },
  pairing: { ...pairing, mainEntry: () => import("./pairing/main") },
  updater: { ...updater, mainEntry: () => import("./updater/main") },
  ssh: { ...ssh, mainEntry: () => import("./ssh/main") },
  wsl: { ...wsl, mainEntry: () => import("./wsl/main") },
  "microsoft-office": microsoftOffice,
  sources,
  goal,
})
```

The window list adds each window entry, loaded with the app:

<!-- source: src/renderer.ts#builtins -->

```ts
/** Built-in plugins with their window entries, by id. The only place host builds name built-ins. */
export const builtins = compose({
  btw: { ...btw, windowEntry: eager(btwRenderer) },
  debug: { ...debug, windowEntry: eager(debugRenderer) },
  terminal: { ...terminal, windowEntry: eager(terminalRenderer) },
  file: { ...file, windowEntry: eager(fileRenderer) },
  review: { ...review, windowEntry: eager(reviewRenderer) },
  details: { ...details, windowEntry: eager(detailsRenderer) },
  browser: { ...browser, windowEntry: eager(browserRenderer) },
  pairing: { ...pairing, windowEntry: eager(pairingRenderer) },
  updater: { ...updater, windowEntry: eager(updaterRenderer) },
  ssh: { ...ssh, windowEntry: eager(sshRenderer) },
  wsl: { ...wsl, windowEntry: eager(wslRenderer) },
  "microsoft-office": { ...microsoftOffice, windowEntry: eager(microsoftOfficeRenderer) },
  sources: { ...sources, windowEntry: eager(sourcesRenderer) },
  goal: { ...goal, windowEntry: eager(goalRenderer) },
})
```

Your own plugin takes the same steps:

1. **Pick the id.** It is your folder name and your key in both built-in lists, and it prefixes your commands, panel keys, stored keys and Ipc ids. A later rename needs the migrations under [Stored state](#stored-state).
2. **Define it.** Create `src/<id>/index.ts` with `Plugin.define({ i18n: { en } })`, and `src/<id>/i18n/en.ts` with your copy. Declare artwork the app's icon catalog does not have as `icons`, from SVG files in `src/<id>/icons/`. Once other locales arrive, load them lazily with `builtinCatalog({ en, de: () => import("./i18n/de") })`.
3. **Declare the tokens.** Put any token another plugin or your main entry needs in `contract.ts`: a `Contract`, a `Registry` or an `Ipc`, each with an id under your plugin's id.
4. **Write the window entry.** In `renderer.tsx`, a `Plugin.Setup<typeof definition>` contributes with `ctx.add`, branches each action on `ctx.use(token)()`, runs side work in `createKeyed`, and keeps heavy UI behind `lazy()` with an `onIdle` preload.
5. **Write the main entry, if you need Node or Electron.** In `main.ts`, a `Plugin.MainSetup` provides your Ipc with `ctx.provide` and tears down with `ctx.onCleanup`.
6. **Declare your state.** Use `Store.global` or `Store.session` in the window and `ctx.storage.store` in main, with a `from` for every older home of the value.
7. **Register both entries** in `src/renderer.ts` and `src/main.ts`, as above. The graph matrix then boots the app with your plugin disabled.
8. **Test it.** Unit-test pure logic beside the code. Prove what the user sees with a case in the area's keeper suite in `packages/app/e2e/regression/`.
9. **Check it.** Run `bun run lint`, which includes `script/sdk-docs.ts`, then `bun run lint:changed`, and `bun typecheck` in `packages/gui-plugins` and `packages/plugin`.
