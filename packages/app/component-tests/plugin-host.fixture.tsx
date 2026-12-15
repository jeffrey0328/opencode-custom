import type { PluginInfo, SessionMessageInfo } from "@opencode/client/promise"
import { DialogProvider, useDialog } from "@opencode/ui/context/dialog"
import { Icon } from "@opencode/ui/icon"
import { Menu } from "@opencode/ui/menu"
import { Toast } from "@opencode/ui/toast"
import {
  MenuItem,
  Panel,
  Page,
  TitlebarItem,
  type Appearance,
  type App,
  type Comments,
  type Context,
  type Composer,
  type Files,
  type FileNode,
  type Keybinds,
  type MountedSession,
  type PanelSidebar,
  type Router,
  type Servers,
  type ServerRef,
  type SessionRef,
  type SessionScreen,
  type Ipc,
  type IpcClient,
  type IpcSpec,
  type Plugin,
  type Storage,
  type StoreOptions,
  type Workspaces,
} from "@opencode/plugin/gui"
import { BuiltinSlot, BuiltinWorkspaceTool, type BuiltinLayout, type BuiltinLocale } from "@opencode/plugin/gui/builtin"
import {
  createComponent,
  createMemo,
  createRoot,
  createSignal,
  ErrorBoundary,
  getOwner,
  onCleanup,
  onMount,
  runWithOwner,
  Show,
  type ParentProps,
} from "solid-js"
import { createStore, produce } from "solid-js/store"
import { Schema } from "effect"
import { render } from "solid-js/web"
import { PlatformProvider, type Platform } from "@/runtime/platform/platform"
import { Persist, persisted } from "@/runtime/persistence/storage"
import { ServerConnection } from "@/runtime/server/registry"
import { ServerScope } from "@/runtime/server/scope"
import { sessionHref } from "@/shell/routes/session"
import { PluginHostProvider, usePluginHost, type HostApiFactories, type PluginInput } from "../src/runtime/plugin/host"
import { createHostApis } from "../src/runtime/plugin/host-apis"
import type { Bridge, Entry } from "@opencode/plugin/gui/host"
import { createRegion, RegionContent } from "../src/runtime/plugin/panels"
import { createSessionScreenLayout } from "../src/session/screen-layout"
import type { SessionModel } from "../src/session/model"
import { createClosedTabs } from "../src/runtime/plugin/closed-tabs"
import { PluginLinks, PluginSlot, PluginThemes } from "../src/runtime/plugin/render"
import { RailItems, TitlebarItems, useTitlebarItems } from "../src/runtime/plugin/titlebar-items"
import { PluginPageScreen } from "../src/runtime/plugin/page"
import { Markdown } from "@opencode/session-ui/markdown"
import { ThemeProvider, useTheme, type ColorScheme } from "@opencode/ui/theme/context"
import { persistedHandle } from "../src/runtime/plugin/stores"
import { LanguageProvider } from "../src/runtime/i18n/language"
import { ExtensionPlugins } from "../src/runtime/plugin/extension-plugins"
import { SessionPluginPills } from "../src/session/composer/plugin-pills"
import { ui } from "../src/runtime/plugin/ui"
import { createMemoryHistory, MemoryRouter, Route, useLocation } from "@solidjs/router"
import { DialogLabRuntime, LAB_SERVER } from "../src/lab/dialog-runtime"
import { draftHref, useTabs } from "../src/shell/tabs/tabs"
import { PluginAttachmentProvider, usePluginAttachment } from "../src/runtime/plugin/host-apis"
import { createDraftLayout, createDraftStripState, type DraftLayout, type DraftStripState } from "../src/runtime/plugin/draft-strip"
import { transferDraftPanels } from "../src/runtime/plugin/host-apis"
import { createDraftRegion, DraftSideRegion } from "../src/new-session/draft-region"
import { createWorkspacePages, WorkspacePageMenu, WorkspacePageSidebarMenu } from "../src/runtime/plugin/workspace-pages"
import { createWorkspace, WorkspacePages, WorkspaceToolbar } from "../src/runtime/plugin/workspace"
import { DraftPaneTabs } from "../src/runtime/plugin/side-region"
import { ConversationContext, type createConversations } from "../src/shell/conversations"
import { createConversationWorkspace } from "../src/shell/state/conversation-workspace"
import { SettingsInterfacePages } from "../src/settings/interface-pages"

export {
  bindPlugin,
  usePlugin,
  CodeBlock,
  CodeBlockAction,
  ComposerPill,
  Contract,
  createKeyed,
  Ipc,
  Page,
  Panel,
  Slot,
  Store,
  Theme,
  TitlebarItem,
} from "@opencode/plugin/gui"

export { Schema }

export { BuiltinSlot }

type PluginHost = ReturnType<typeof usePluginHost>

/** What the app interface hands the real host APIs when it mounts. */
type Interface = Parameters<ReturnType<typeof createHostApis>["attach"]>[0]

/** The host APIs a mounted fixture created, once it rendered. */
type Captured = { apis?: ReturnType<typeof createHostApis>; discard?: () => void }

/** A value the fixture's storage holds as JSON. */
type Json = string | number | boolean | null | readonly Json[] | { readonly [key: string]: Json }

export { createComponent, createMemo, createRoot, createSignal, getOwner, onCleanup, runWithOwner, useDialog }

const layout: BuiltinLayout = {
  fitsSide: () => true,
  narrow: () => false,
  ready: () => true,
  open() {},
  close() {},
  toggle() {},
  hide() {},
  state: () => "closed",
  stored: () => [],
  side: { opened: () => false, toggle() {}, menu: () => [], width: () => undefined, resize() {} },
  sidebar: { opened: () => true },
  scroll: { get: () => undefined, set() {} },
  settings() {},
  project() {},
  draft() {},
  command() {},
}

const about: App = { name: "opencode", version: "", channel: "dev", platform: "desktop", packaged: false }

const locale: BuiltinLocale = { locale: () => "en", direction: () => "ltr", setDirection() {} }

const appearance: Appearance = { font: () => "monospace", mode: () => "light" }

const router: Router = { routing: () => false, path: () => "/" }

const keybinds: Keybinds = { keybind: () => [], keys: (bind) => bind.split("+"), matches: () => false }

const servers: Servers = { list: () => [], get: () => undefined }

const workspaces: Workspaces = { on: () => () => undefined }

/** Every HostApi faked at its boundary, with the given storage; `ui` is the app's own components, which have none. */
function fakeApis(storage: (plugin: string) => Storage): HostApiFactories {
  return {
    app: () => about,
    conversationSidebar: () => () => false,
    locale: () => locale,
    appearance: () => appearance,
    router: () => router,
    keybinds: () => keybinds,
    servers: () => servers,
    workspaces: () => workspaces,
    desktop: () => undefined,
    sessions: () => ({ list: () => [], current: () => undefined, draft: () => undefined }),
    screen: () => ({ current: () => undefined }),
    layout: () => layout,
    storage,
    system: () => ({ copy: async () => {}, save: async () => false, openExternal() {} }),
    embeds: () => ({ View: () => null, capture: async () => undefined }),
    toast: () => ({ show: () => ({ dismiss() {} }) }),
    tabs: () => ({ list: () => [], open() {}, focus() {}, move() {}, close() {} }),
    attention: () => ({ notify: async () => ({ notification: false, sound: false }) }),
    commands: () => ({ run: () => false }),
    ui: () => ui,
  }
}

/** The fake HostApis' app interface, which is always mounted: a dialog shows at once. */
function mounted(run: () => void) {
  run()

  return () => undefined
}

/** Storage that no test of `mountPluginHost` reads. */
const unused = (): Storage => {
  throw new Error("The fixture plugin reads no storage")
}

/** Resolves once `check` holds, checking every frame; rejects after five seconds. */
export async function until(check: () => boolean) {
  const deadline = performance.now() + 5000

  while (!check()) {
    if (performance.now() > deadline) throw new Error("The fixture never reached the expected state")
    await new Promise((resolve) => requestAnimationFrame(resolve))
  }
}

/** Mounts the real plugin host with one plugin whose every renderer load settles when the test says so. */
export function mountPluginHost() {
  const loads: PromiseWithResolvers<{ default: Plugin.Setup<Entry> }>[] = []
  const [disabled, setDisabled] = createSignal<ReadonlySet<string>>(new Set())
  const hosts: PluginHost[] = []
  const container = document.createElement("div")
  document.body.appendChild(container)

  function Capture() {
    hosts.push(usePluginHost())

    return null
  }

  const dispose = render(
    () => (
      <LanguageProvider locale="en">
        <DialogProvider>
          <PluginHostProvider
            definitions={() => [
              {
                id: "fixture",
                windowEntry: () => {
                  const load = Promise.withResolvers<{ default: Plugin.Setup<Entry> }>()
                  loads.push(load)

                  return load.promise
                },
              },
            ]}
            disabled={disabled}
            apis={fakeApis(unused)}
            whenMounted={mounted}
          >
            <Capture />
          </PluginHostProvider>
        </DialogProvider>
      </LanguageProvider>
    ),
    container,
  )

  return {
    unmount: () => {
      dispose()
      container.remove()
    },
    /** Resolves the nth renderer load (the first by default) with this setup. */
    load: (setup: Plugin.Setup<Entry>, index = 0) => loads[index].resolve({ default: setup }),
    /** Rejects the nth renderer load. */
    fail: (index: number, cause: unknown) => loads[index].reject(cause),
    /** Renderer loads requested so far. */
    count: () => loads.length,
    reload: () => hosts[0]?.reload("fixture"),
    disable: () => setDisabled(new Set(["fixture"])),
    enable: () => setDisabled(new Set<string>()),
    status: () => hosts[0]?.status("fixture"),
    /** Contributions the host holds for a registry; readable after the host unmounts. */
    entries: (registry: string) => hosts[0]?.state.entries[registry]?.length ?? 0,
  }
}

/**
 * Mounts the real host over these definitions, before any session mounts, with the HostApis faked at their
 * boundary. Storage is the real persisted store of a desktop window whose reads wait until `release()`; `stored` seeds
 * it. Renders the `window.bottom` slot once the startup gate opens.
 */
export function mountPlugins(input: {
  definitions: readonly Entry[]
  disabled?: readonly string[]
  bridge?: Bridge
  stored?: Readonly<Record<string, Json>>
  /** Shows the production Extensions › Plugins rows of the desktop app's own server, which lists these plugins. */
  plugins?: readonly PluginInfo[]
  /** The client of an Ipc while main provides it, as a desktop window's bridge reports it. Omitted: the web. */
  ipc?: (token: Ipc) => IpcClient<IpcSpec> | undefined
  /** Whether main failed to answer the window's subscribe to an Ipc. */
  ipcFailed?: (token: Ipc) => boolean
  /** What a plugin's GUI reads of its server plugin. Omitted: every plugin is a built-in. */
  plugin?: (id: string) => PluginInput | undefined
}) {
  const held = Promise.withResolvers<void>()
  const saved = { ...input.stored }
  const [disabled, setDisabled] = createSignal<ReadonlySet<string>>(new Set(input.disabled ?? []))
  const [definitions, setDefinitions] = createSignal(input.definitions)
  const hosts: PluginHost[] = []
  const container = document.createElement("div")
  document.body.appendChild(container)

  const platform: Platform = {
    platform: "desktop",
    plugins: input.bridge,
    windowID: "plugin-host-fixture",
    openExternal: () => undefined,
    openDirectoryPickerDialog: async () => null,
    restart: async () => undefined,
    notify: async () => undefined,
    storage: () => ({
      getItem: async (key: string) => {
        await held.promise

        return key in saved ? JSON.stringify(saved[key]) : null
      },
      setItem: async (key: string, value: string) => {
        saved[key] = JSON.parse(value)
      },
      removeItem: async () => undefined,
    }),
  }

  const storage = (plugin: string): Storage => ({
    store<S extends Schema.ConstraintCodec<object, unknown>>(key: string, options: StoreOptions<S>) {
      const pair = persisted(Persist.global(`plugin.${plugin}.${key}`), options.schema, options.initial, platform)

      return persistedHandle({ store: pair[0], set: pair[1], init: pair[3].promise })
    },
    memory: (_key, options) => {
      const [value, set] = createStore(options.initial)

      return [value, (mutation) => set(produce(mutation))] as const
    },
    remove() {},
  })

  function Capture() {
    const host = usePluginHost()
    hosts.push(host)

    return (
      <Show when={host.ready()}>
        <Show when={input.plugins}>
          {(plugins) => (
            <div data-testid="extension-plugins">
              <ExtensionPlugins plugins={plugins()} own />
            </div>
          )}
        </Show>
        <PluginSlot at="window.bottom" input={{}} />
      </Show>
    )
  }

  // Errors that escape the host to the boundary above it, which in the app replaces the whole window.
  const escaped: string[] = []

  const dispose = render(
    () => (
      <ErrorBoundary
        fallback={(error) => {
          escaped.push(String(error))

          return null
        }}
      >
        <PlatformProvider value={platform}>
          <LanguageProvider locale="en">
            <DialogProvider>
              {/* With a bridge, main's plugin manager holds the enable settings, as in a desktop window. */}
              <PluginHostProvider
                definitions={definitions}
                disabled={input.bridge ? undefined : disabled}
                bridge={input.bridge}
                apis={fakeApis(storage)}
                whenMounted={mounted}
                ipc={input.ipc}
                ipcFailed={input.ipcFailed}
                plugin={input.plugin}
              >
                <Capture />
              </PluginHostProvider>
            </DialogProvider>
          </LanguageProvider>
        </PlatformProvider>
      </ErrorBoundary>
    ),
    container,
  )

  return {
    container,
    unmount: () => {
      dispose()
      container.remove()
    },
    /** What the window has written to storage, seeded with `stored`. */
    saved: () => ({ ...saved }),
    /** Lets the held storage reads answer. */
    release: () => held.resolve(),
    disable: (ids: readonly string[]) => setDisabled(new Set(ids)),
    /** Replaces the definitions, as plugin GUIs join, reload and leave. */
    define: (next: readonly Entry[]) => setDefinitions(next),
    reload: (id: string) => hosts[0]?.reload(id),
    ready: () => hosts[0]?.ready() ?? false,
    status: (id: string) => hosts[0]?.status(id),
    failure: (id: string) => hosts[0]?.failure(id),
    entries: (registry: string) => hosts[0]?.state.entries[registry]?.length ?? 0,
    /** Errors that reached the error boundary above the host. */
    escaped: () => [...escaped],
  }
}

const web: Platform = {
  platform: "web",
  openExternal: () => undefined,
  restart: async () => undefined,
  notify: async () => undefined,
}

/** A stand-in for the app interface the real host APIs attach to; each test overrides what it observes. */
function standIn(overrides: Partial<Interface>): Interface {
  return {
    conversationSidebar: () => false,
    sessions: () => [],
    current: () => undefined,
    tabs: { list: () => [], open() {}, focus() {}, move() {}, close() {} },
    screen: () => undefined,
    scope: () => ServerScope.local,
    scoped: () => undefined,
    layout: {
      ready: () => true,
      open() {},
      close() {},
      toggle() {},
      hide() {},
      state: () => "closed",
      stored: () => [],
      side: { opened: () => true, toggle() {}, menu: () => [], width: () => undefined, resize() {} },
      sidebar: { opened: () => false },
      scroll: { get: () => undefined, set() {} },
    },
    settings() {},
    project() {},
    draft() {},
    command() {},
    run: () => false,
    notify: async () => ({ notification: false, sound: false }),
    font: () => "fixture mono",
    mode: () => "dark",
    routing: () => false,
    path: () => "/",
    keybind: () => [],
    matches: () => false,
    servers: () => ["local"],
    server: () => undefined,
    ...overrides,
  }
}

/** The real host over the real HostApis of a web window; `mounted`, when given, attaches as the app interface. */
function RealHost(
  props: ParentProps<{
    definitions: readonly Entry[]
    captured: Captured
    mounted?: Interface
    disabled?: () => ReadonlySet<string>
    builtins?: ReadonlySet<string>
  }>,
) {
  const apis = createHostApis()
  props.captured.apis = apis

  if (props.mounted) onCleanup(apis.attach(props.mounted))

  return (
    <PluginHostProvider
      definitions={() => props.definitions}
      disabled={props.disabled ?? (() => new Set<string>())}
      builtins={props.builtins}
      apis={apis.apis}
      whenMounted={apis.whenMounted}
    >
      {props.children}
    </PluginHostProvider>
  )
}

/**
 * Mounts the real host, the side region and the session screen's layout in a row `width` pixels wide, with every
 * panel's `main` tab stored. `select(key)` selects a tab as the user does; `drag(width)` drags the divider to that chat
 * panel width, once `handle()` shows the row is measured. The chat panel (`data-testid="chat"`) takes the width the
 * layout gives it. The conversation's own width
 * and the per-panel widths are in-memory stores, read back through `conversation()` and `widths()`.
 */
export function mountPanelWidths(input: { definitions: readonly Entry[]; active: string; width: number }) {
  const container = document.createElement("div")
  document.body.appendChild(container)
  const captured: Captured = {}
  const [active, setActive] = createSignal(input.active)

  const [conversation, setConversation] = createStore<{ width: number; resized: boolean }>({
    width: 600,
    resized: false,
  })

  const [widths, setWidths] = createStore<Record<string, number>>({})
  const layouts: ReturnType<typeof createSessionScreenLayout>[] = []

  const value = { key: "fixture\na", id: "a", tab: "a", pending: false, location: { directory: "/repo" }, visit: {} }

  // SAFETY: the region passes the session through; the test's plugins read nothing of it.
  // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- see SAFETY above
  const view = () => value as unknown as MountedSession

  // SAFETY: the test's plugins never read the screen.
  // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- see SAFETY above
  const screen = {} as unknown as SessionScreen

  const model = {
    isDesktop: () => true,
    identity: { params: { id: "a" } },
    layout: {
      view: () => ({
        side: { opened: () => true },
        session: {
          width: () => conversation.width,
          resized: () => conversation.resized,
          resize: (width: number) => setConversation({ width, resized: true }),
        },
      }),
    },
  }

  // SAFETY: the screen layout reads only `isDesktop`, `identity.params.id` and the view's side and session fields.
  // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- see SAFETY above
  const session = model as unknown as SessionModel

  function Screen() {
    const host = usePluginHost()
    const all = () => host.items(Panel).map((item) => `${item.plugin}:main`)

    const region = createRegion({
      region: "side",
      view,
      screen,
      tabs: () => ({
        tabs: () => ({ all: all(), active: active() }),
        all,
        active,
        setAll() {},
        setActive: (key) => key && setActive(key),
        close() {},
        remap() {},
        target() {},
      }),
      closed: createClosedTabs(),
      open() {},
      side: () => ({ opened: () => true, toggle() {} }),
    })

    const layout = createSessionScreenLayout(session, {
      wide: region.wide,
      panel: region.pane("side").selected,
      widths: { get: (panel) => widths[panel], set: (panel, width) => setWidths(panel, width) },
    })

    layouts.push(layout)

    return (
      <div ref={layout.panel.ref} style={{ display: "flex", gap: "8px", width: `${input.width}px` }}>
        <div data-testid="chat" style={{ "flex-shrink": "0", width: layout.panel.width() }} />
        <div data-testid="side" style={{ flex: "1" }} />
      </div>
    )
  }

  const dispose = render(
    () => (
      <LanguageProvider locale="en">
        <PlatformProvider value={web}>
          <DialogProvider>
            <RealHost definitions={input.definitions} captured={captured}>
              <Screen />
            </RealHost>
          </DialogProvider>
        </PlatformProvider>
      </LanguageProvider>
    ),
    container,
  )

  return {
    select: (key: string) => setActive(key),
    drag: (width: number) => layouts[0]?.panel.resize(width),
    /** The chat panel width the divider's handle starts a drag from, once the row is measured. */
    handle: () => layouts[0]?.panel.resizedWidth(),
    chat: () => container.querySelector<HTMLElement>('[data-testid="chat"]')?.getBoundingClientRect().width,
    conversation: () => ({ ...conversation }),
    widths: () => ({ ...widths }),
    unmount: () => {
      dispose()
      container.remove()
    },
  }
}

/**
 * Mounts the real host and HostApis, and the parts of the session screen that render plugin content for the routed
 * session: the side region (`createRegion`, `RegionContent`) with every panel's tabs stored, the
 * `session.panel.end` slot, whose input the screen builds this way, and the `session.location.menu` slot inside a
 * "Project menu" the way the session header's project menu holds it. `route(id)` routes a session the way the screen
 * does: a new session object each time, delivered through the same reactive inputs, while the one screen object
 * `ctx.screen` returns follows the route. Its composer records which session each attachment reached.
 */
export function mountSessionRegion(input: {
  definitions: readonly Entry[]
  active: string
  /** The routed session's messages, as its server holds them. */
  messages?: readonly SessionMessageInfo[]
}) {
  const container = document.createElement("div")
  document.body.appendChild(container)
  const hosts: PluginHost[] = []
  const captured: Captured = {}
  const attached: string[] = []

  const object = (id: string) => {
    const value = {
      key: `fixture\n${id}`,
      id,
      tab: id,
      pending: false,
      location: { directory: "/repo" },
      visit: {},
      server: { data: { session: { message: { list: () => input.messages ?? [] } } } },
    }

    // SAFETY: the region and slot pass the object through; the test's plugins read only `key`, `id` and the
    // server's message list.
    // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- see SAFETY above
    return value as unknown as MountedSession
  }

  const [view, setView] = createSignal(object("a"))
  const [routed, setRouted] = createSignal(true)

  const route = {
    composer: { attach: () => void attached.push(view().id), update() {}, detach() {} },
  }

  // SAFETY: the test's plugin reads only `composer.attach` of the screen.
  // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- see SAFETY above
  const screen = route as unknown as SessionScreen

  const sidebar: PanelSidebar = {
    opened: () => false,
    width: () => 0,
    transition: () => false,
    resize() {},
    toggle() {},
    side: () => "start",
    move() {},
  }

  function Region() {
    const host = usePluginHost()
    hosts.push(host)
    // Every panel's `main` tab is stored, and `active` selected, as a strip restored after a reload.
    const all = () => host.items(Panel).map((item) => `${item.plugin}:main`)

    const region = createRegion({
      region: "side",
      view,
      screen,
      tabs: () => ({
        tabs: () => ({ all: all(), active: input.active }),
        all,
        active: () => input.active,
        setAll() {},
        setActive() {},
        close() {},
        remap() {},
        target() {},
      }),
      closed: createClosedTabs(),
      open() {},
      side: () => ({ opened: () => true, toggle() {} }),
    })

    return (
      <Show when={host.ready()}>
        <PluginSlot
          at="session.panel.end"
          input={{
            get session() {
              return view()
            },
            screen,
          }}
        />
        <Menu modal={false}>
          {/* Without text, so the cases that read the region's text see only the plugins'. */}
          <Menu.Trigger aria-label="Project menu" style={{ width: "16px", height: "16px" }} />
          <Menu.Portal>
            <Menu.Content>
              <PluginSlot
                at="session.location.menu"
                input={{
                  get session() {
                    return view()
                  },
                  screen,
                  shown: true,
                }}
              />
            </Menu.Content>
          </Menu.Portal>
        </Menu>
        <RegionContent
          pane={region.pane("side")}
          view={view()}
          screen={screen}
          frame={{
            shown: () => true,
            present: () => true,
            placement: () => "side",
            reserve: () => false,
            animate: () => false,
            sidebar,
          }}
        />
      </Show>
    )
  }

  const dispose = render(
    () => (
      <LanguageProvider locale="en">
        <PlatformProvider value={web}>
          <DialogProvider>
            <RealHost
              definitions={input.definitions}
              captured={captured}
              mounted={standIn({ current: () => (routed() ? view() : undefined), screen: () => screen })}
            >
              <Region />
            </RealHost>
          </DialogProvider>
        </PlatformProvider>
      </LanguageProvider>
    ),
    container,
  )

  return {
    container,
    /** Routes a session: the screen creates a new session object for it. */
    route: (id: string) => setView(object(id)),
    /** The route leaves while its old screen has not unmounted yet. */
    leave: () => setRouted(false),
    /** The session each composer attachment reached, in order. */
    attached,
    status: (id: string) => hosts[0]?.status(id),
    unmount: () => {
      dispose()
      container.remove()
    },
  }
}

/**
 * Mounts the real host's theme contributions into the app's theme provider, as the window does. `options` reads the
 * theme picker's choices as Settings › Appearance lists them; `disable` and `enable` toggle a plugin as
 * Extensions › Plugins does. With `pending`, the plugin list has not arrived until `load()`. `applied` counts the
 * provider's `onThemeApplied` calls, which show a desktop window. `preview`, `previewScheme`, `commit` and `cancel`
 * drive the provider's preview, as the Lab does.
 */
export function mountThemes(input: { definitions: readonly Entry[]; pending?: true }) {
  const container = document.createElement("div")
  document.body.appendChild(container)
  const [disabled, setDisabled] = createSignal<ReadonlySet<string>>(new Set())
  const [loaded, setLoaded] = createSignal(!input.pending)
  const hosts: PluginHost[] = []
  const themes: ReturnType<typeof useTheme>[] = []
  const applied = { count: 0 }

  function Capture() {
    hosts.push(usePluginHost())
    themes.push(useTheme())

    return null
  }

  const dispose = render(
    () => (
      <ThemeProvider onThemeApplied={() => void applied.count++}>
        <LanguageProvider locale="en">
          <DialogProvider>
            <PluginHostProvider
              definitions={() => input.definitions}
              disabled={disabled}
              apis={fakeApis(unused)}
              whenMounted={mounted}
            >
              <PluginThemes loaded={loaded} />
              <Capture />
            </PluginHostProvider>
          </DialogProvider>
        </LanguageProvider>
      </ThemeProvider>
    ),
    container,
  )

  return {
    status: (id: string) => hosts[0]?.status(id),
    options: () => themes[0]?.ids().map((id) => ({ id, name: themes[0]?.name(id) })) ?? [],
    select: (id: string) => themes[0]?.setTheme(id),
    selected: () => themes[0]?.themeId(),
    mode: () => themes[0]?.mode(),
    preview: (id: string) => themes[0]?.previewTheme(id),
    previewScheme: (scheme: ColorScheme) => themes[0]?.previewColorScheme(scheme),
    commit: () => themes[0]?.commitPreview(),
    cancel: () => themes[0]?.cancelPreview(),
    applied: () => applied.count,
    load: () => setLoaded(true),
    disable: (id: string) => setDisabled(new Set([id])),
    enable: () => setDisabled(new Set<string>()),
    unmount: () => {
      dispose()
      container.remove()
    },
  }
}

/**
 * Mounts the real host and the composer lane's plugin pills for one session, as the composer region renders them
 * (right-aligned). The session's directory is `/repo`.
 */
export function mountComposerPills(input: { definitions: readonly Entry[] }) {
  const container = document.createElement("div")
  container.dataset.testid = "composer-pills"
  container.style.position = "relative"
  container.style.marginTop = "240px"
  document.body.appendChild(container)
  const hosts: PluginHost[] = []
  const captured: Captured = {}

  const value = { key: "fixture\na", id: "a", directory: "/repo", visit: {} }

  // SAFETY: the pill renderer passes the session through; the test's plugins read only `directory`.
  // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- see SAFETY above
  const session = value as unknown as MountedSession

  // SAFETY: as above; the test's plugins never read the screen.
  // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- see SAFETY above
  const screen = {} as unknown as SessionScreen

  function Pills() {
    const host = usePluginHost()
    hosts.push(host)

    return (
      <Show when={host.ready()}>
        <SessionPluginPills session={session} screen={screen} alignment={() => "end"} />
      </Show>
    )
  }

  const dispose = render(
    () => (
      <LanguageProvider locale="en">
        <PlatformProvider value={web}>
          <DialogProvider>
            <RealHost definitions={input.definitions} captured={captured}>
              <Pills />
            </RealHost>
          </DialogProvider>
        </PlatformProvider>
      </LanguageProvider>
    ),
    container,
  )

  return {
    status: (id: string) => hosts[0]?.status(id),
    failure: (id: string) => hosts[0]?.failure(id),
    unmount: () => {
      dispose()
      container.remove()
    },
  }
}

/** Mounts the app's own icon component outside every plugin and host, as any part of the app draws an icon by name. */
export function mountAppIcon(name: string) {
  const container = document.createElement("div")
  container.dataset.testid = "app-icon"
  document.body.appendChild(container)

  const dispose = render(() => <Icon name={name} />, container)

  return {
    unmount: () => {
      dispose()
      container.remove()
    },
  }
}

/**
 * Mounts the real host and one message's production Markdown inside the session screen's `PluginLinks`, for a session
 * whose directory is `/repo`. `show(text, streaming)` replaces the message as a stream does; `define` replaces the
 * plugins, as plugin GUIs join and leave.
 */
export function mountCodeBlocks(input: { definitions: readonly Entry[] }) {
  const container = document.createElement("div")
  container.dataset.testid = "code-blocks"
  document.body.appendChild(container)
  const hosts: PluginHost[] = []
  const captured: Captured = {}
  const [definitions, setDefinitions] = createSignal(input.definitions)
  const [message, setMessage] = createStore({ text: "", streaming: false })

  const value = { key: "fixture\na", id: "a", tab: "a", pending: false, directory: "/repo", visit: {} }

  // SAFETY: PluginLinks passes the session through; the test's plugins read only `directory`.
  // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- see SAFETY above
  const session = value as unknown as MountedSession

  function Message() {
    const host = usePluginHost()
    hosts.push(host)

    return (
      <Show when={host.ready()}>
        <PluginLinks session={session}>
          <Markdown text={message.text} streaming={message.streaming} />
        </PluginLinks>
      </Show>
    )
  }

  function Host() {
    const apis = createHostApis()
    captured.apis = apis

    return (
      <PluginHostProvider
        definitions={definitions}
        disabled={() => new Set<string>()}
        apis={apis.apis}
        whenMounted={apis.whenMounted}
      >
        <Message />
      </PluginHostProvider>
    )
  }

  const dispose = render(
    () => (
      <LanguageProvider locale="en">
        <PlatformProvider value={web}>
          <DialogProvider>
            <Host />
          </DialogProvider>
        </PlatformProvider>
      </LanguageProvider>
    ),
    container,
  )

  return {
    show: (text: string, streaming = false) => setMessage({ text, streaming }),
    define: (next: readonly Entry[]) => setDefinitions(next),
    status: (id: string) => hosts[0]?.status(id),
    failure: (id: string) => hosts[0]?.failure(id),
    unmount: () => {
      dispose()
      container.remove()
    },
  }
}

/**
 * Mounts the real host over the real HostApis of a web window, before the app interface mounts, with the window's
 * toast region. `attach()` mounts a stand-in for the interface: its layout records each write and reports a tab it
 * opened as visible, its server is the local one, and its mono font is "fixture mono".
 */
export function mountHostApis(input: { definitions: readonly Entry[] }) {
  const container = document.createElement("div")
  document.body.appendChild(container)
  const writes: string[] = []
  const [opened, setOpened] = createSignal<readonly string[]>([])
  const hosts: PluginHost[] = []
  const captured: Captured = {}
  const layout = standIn({}).layout

  const mounted = standIn({
    layout: {
      ...layout,
      open(key) {
        writes.push(`open ${key}`)
        setOpened((keys) => [...keys, key])
      },
      close: (key) => void writes.push(`close ${key}`),
      toggle: (key) => void writes.push(`toggle ${key}`),
      state: (key) => (opened().includes(key) ? "visible" : "closed"),
      scroll: { get: () => undefined, set: (_session, key) => void writes.push(`scroll ${key}`) },
    },
    settings: (page) => void writes.push(`settings ${page}`),
  })

  function Capture() {
    hosts.push(usePluginHost())

    return null
  }

  const dispose = render(
    () => (
      <LanguageProvider locale="en">
        <PlatformProvider value={web}>
          <DialogProvider>
            <RealHost definitions={input.definitions} captured={captured}>
              <Capture />
            </RealHost>
            <Toast.Region />
          </DialogProvider>
        </PlatformProvider>
      </LanguageProvider>
    ),
    container,
  )

  return {
    /** Layout writes the interface received, in order. */
    writes,
    /** Mounts the interface. */
    attach: () => void captured.apis?.attach(mounted),
    reload: (id: string) => hosts[0]?.reload(id),
    status: (id: string) => hosts[0]?.status(id),
    unmount: () => {
      dispose()
      container.remove()
    },
  }
}

/**
 * Mounts the real host and HostApis under a memory router, and the titlebar's pills for the plugins' `TitlebarItem`s,
 * as the titlebar renders them. `go(path)` routes as the shell does and resolves once that route has landed, so
 * `pills()` reads the labels on screen there.
 */
export function mountTitlebarItems(input: { definitions: readonly Entry[]; rail?: true }) {
  const container = document.createElement("div")
  container.dataset.testid = "titlebar-items"
  document.body.appendChild(container)
  const captured: Captured = {}
  const history = createMemoryHistory()
  let current: ReturnType<typeof useLocation> | undefined

  history.set({ value: "/", replace: true, scroll: false })

  function Pills() {
    const host = usePluginHost()
    const items = useTitlebarItems()
    current = useLocation()

    return (
      <Show when={host.ready()}>
        {input.rail ? (
          <div data-testid="rail">
            <RailItems items={items} />
          </div>
        ) : (
          <TitlebarItems items={items} />
        )}
      </Show>
    )
  }

  const dispose = render(
    () => (
      <ThemeProvider onThemeApplied={() => undefined}>
        <MemoryRouter history={history}>
          <Route
            path="*all"
            component={() => (
              <LanguageProvider locale="en">
                <PlatformProvider value={web}>
                  <DialogProvider>
                    {/* The pills' page actions read the shell's tabs, which the Lab runtime provides. */}
                    <DialogLabRuntime>
                      <RealHost definitions={input.definitions} captured={captured}>
                        <Pills />
                      </RealHost>
                    </DialogLabRuntime>
                  </DialogProvider>
                </PlatformProvider>
              </LanguageProvider>
            )}
          />
        </MemoryRouter>
      </ThemeProvider>
    ),
    container,
  )

  return {
    container,
    /** A conversation's route, as the shell links to one. */
    conversation: sessionHref(ServerConnection.Key.make("sidecar"), "s_1"),
    /** Routes to `path`, once the router shows it. */
    async go(path: string) {
      history.set({ value: path, scroll: false })
      await until(() => !!current && `${current.pathname}${current.search}` === path)
    },
    /** The accessible labels of the pills on screen, in order. */
    pills: () =>
      Array.from(container.querySelectorAll(input.rail ? '[data-testid="rail"] button' : PILL_BUTTONS), (button) =>
        button.getAttribute("aria-label"),
      ),
    /** Clicks a pill by its accessible name once it is on screen. */
    async press(name: string) {
      await until(() => find(name) !== undefined)
      find(name)?.click()
    },
    unmount: () => {
      dispose()
      container.remove()
    },
  }

  function find(name: string) {
    return Array.from(container.querySelectorAll("button")).find((button) => button.getAttribute("aria-label") === name)
  }
}

/**
 * Mounts the real host, the titlebar's pills and the plugin page screen under a memory router, in the Lab runtime
 * that provides the shell's tabs. `openDraft()` opens a draft tab and routes to it: the route a page returns to, as a
 * conversation the user had open is. `press(name)` clicks a button by its accessible name once it is on screen, and
 * `disable(ids)` disables plugins as Settings does. `route()` is the router's path and search, `page()` the text of the
 * page frame, or undefined when no frame is shown.
 */
export function mountPluginPages(input: { definitions: readonly Entry[]; rail?: true }) {
  const container = document.createElement("div")
  container.dataset.testid = "plugin-pages"
  document.body.appendChild(container)
  const captured: Captured = {}
  const history = createMemoryHistory()
  const hosts: PluginHost[] = []
  const [disabled, setDisabled] = createSignal<ReadonlySet<string>>(new Set())
  let current: ReturnType<typeof useLocation> | undefined
  let tabs: ReturnType<typeof useTabs> | undefined

  history.set({ value: "/", replace: true, scroll: false })

  function Screen() {
    const host = usePluginHost()
    const items = useTitlebarItems()
    const location = useLocation()
    hosts.push(host)
    current = location
    tabs = useTabs()

    return (
      <Show when={host.ready()}>
        {input.rail ? (
          <div data-testid="rail">
            <RailItems items={items} />
          </div>
        ) : (
          <TitlebarItems items={items} />
        )}
        <Show when={location.pathname.startsWith("/plugin/")}>
          <PluginPageScreen />
        </Show>
      </Show>
    )
  }

  const dispose = render(
    () => (
      <ThemeProvider onThemeApplied={() => undefined}>
        <MemoryRouter history={history}>
          <Route
            path="*all"
            component={() => (
              <LanguageProvider locale="en">
                <PlatformProvider value={web}>
                  <DialogProvider>
                    <DialogLabRuntime>
                      <RealHost definitions={input.definitions} captured={captured} disabled={disabled}>
                        <Screen />
                      </RealHost>
                    </DialogLabRuntime>
                  </DialogProvider>
                </PlatformProvider>
              </LanguageProvider>
            )}
          />
        </MemoryRouter>
      </ThemeProvider>
    ),
    container,
  )

  const route = () => (current ? `${current.pathname}${current.search}` : undefined)

  async function go(path: string) {
    history.set({ value: path, scroll: false })
    await until(() => route() === path)
  }

  function find(name: string) {
    return Array.from(container.querySelectorAll("button")).find(
      (button) => (button.getAttribute("aria-label") ?? button.textContent?.trim()) === name,
    )
  }

  return {
    container,
    route,
    go,
    async openDraft() {
      if (!tabs) throw new Error("The shell's tabs did not mount")

      const tab = await tabs.newDraft({ server: ServerConnection.key(LAB_SERVER), directory: DRAFT_DIRECTORY })
      const path = draftHref(tab.draftID)

      await until(() => route() === path)

      return path
    },
    async press(name: string) {
      await until(() => find(name) !== undefined)
      find(name)?.click()
    },
    /** The accessible labels and `aria-pressed` values of the pills on screen, in order. */
    pills: () =>
      Array.from(container.querySelectorAll(input.rail ? '[data-testid="rail"] button' : PILL_BUTTONS), (button) => ({
        label: button.getAttribute("aria-label"),
        pressed: button.getAttribute("aria-pressed"),
      })),
    page: () => container.querySelector('[data-slot="plugin-page"]')?.textContent ?? undefined,
    failure: (id: string) => hosts[0]?.failure(id),
    disable: (ids: readonly string[]) => setDisabled(new Set(ids)),
    unmount: () => {
      dispose()
      container.remove()
    },
  }
}

const DRAFT_DIRECTORY = "/draft"

const PILL_BUTTONS = '[data-slot="titlebar-update"] button'

/** The workspace menus and page renderer under the real host, with a removable plugin contribution. */
export function mountWorkspacePages() {
  const container = document.createElement("div")
  container.dataset.testid = "workspace-pages"
  document.body.appendChild(container)
  const captured: Captured = {}
  const [disabled, setDisabled] = createSignal<ReadonlySet<string>>(new Set())
  const [left, setLeft] = createSignal<string>()
  const [right, setRight] = createSignal<string>()

  const definitions: Entry[] = [
    {
      id: "@fixture/pages",
      windowEntry: async () => ({
        default: (ctx: Context) => {
          ctx.add(Page, {
            id: "a b",
            title: "Reports",
            render: (props) => Object.assign(document.createElement("button"), {
              textContent: "Close reports",
              onclick: props.close,
            }),
          })
          ctx.add(TitlebarItem, { id: "action", label: "Ordinary action", run() {} })
          ctx.add(TitlebarItem, { id: "reports", label: "Reports", page: "a b" })
        },
      }),
    },
    // A pack that adds a side-panel entry and no page, so Settings › Interface extensions lists it too.
    {
      id: "@fixture/panel",
      windowEntry: async () => ({
        default: (ctx: Context) => {
          ctx.add(MenuItem, { menu: "session.panel", id: "inspect", title: "Inspect", icon: "plus", run() {} })
        },
      }),
    },
  ]

  function Screen() {
    const pages = createWorkspacePages()

    return (
      <>
        <div data-testid="left-menu"><WorkspacePageSidebarMenu onOpen={setLeft} /></div>
        <div data-testid="right-menu"><WorkspacePageMenu onOpen={setRight} /></div>
        <div data-testid="page-settings"><SettingsInterfacePages /></div>
        <div data-testid="project-page-settings"><SettingsInterfacePages project /></div>
        <div data-testid="left-key">{left()}</div>
        <div data-testid="right-key">{right()}</div>
        <div data-testid="left-page"><Show when={left()} keyed>{(key) => pages.render(key, () => setLeft())}</Show></div>
        <div data-testid="right-page"><Show when={right()} keyed>{(key) => pages.render(key, () => setRight())}</Show></div>
        <button onClick={() => setDisabled(new Set(["@fixture/pages"]))}>Disable plugin</button>
      </>
    )
  }

  const dispose = render(() => (
    <ThemeProvider onThemeApplied={() => undefined}>
      <MemoryRouter>
        <Route path="*all" component={() => (
          <LanguageProvider locale="en">
            <PlatformProvider value={web}>
              <DialogProvider>
                <DialogLabRuntime>
                  <RealHost definitions={definitions} captured={captured} disabled={disabled}>
                    <Screen />
                  </RealHost>
                </DialogLabRuntime>
              </DialogProvider>
            </PlatformProvider>
          </LanguageProvider>
        )} />
      </MemoryRouter>
    </ThemeProvider>
  ), container)

  return { unmount: () => { dispose(); container.remove() } }
}

const WORKSPACE_NOTES_KEY = "builtin:notes"

const WORKSPACE_REPORTS_KEY = "@fixture/reports:reports"

/**
 * Mounts the real workspace model in the way the session screen builds it, over the real host: the left sidebar's page
 * menu, the side region's toolbar and chooser, the side pane's content, and Settings › Interface extensions. A built-in
 * package contributes a "Notes" workspace tool whose tab is already in the strip; a non-built-in package contributes a
 * full page and a `session.panel` item that share the local id "reports", plus the panel those tabs render. The strip's
 * drawn keys and the tab it selects are shown for the test.
 */
export function mountWorkspaceSideRegion() {
  const container = document.createElement("div")
  container.dataset.testid = "workspace-side-region"
  container.style.cssText = "display:flex;flex-direction:column;gap:8px;padding:8px;width:960px"
  document.body.appendChild(container)
  const captured: Captured = {}

  // A session whose side region already shows the Notes tool: the strip a panel opened from the right must keep.
  const [strip, setStrip] = createSignal<DraftStripState>({
    ...createDraftStripState(),
    tabs: { tabs: { all: [WORKSPACE_NOTES_KEY], active: WORKSPACE_NOTES_KEY } },
  })

  const layout = createDraftLayout({
    key: "fixture\nreports",
    state: strip,
    set: setStrip,
    panels: { transient: () => new Set<string>(), defaults: () => [] },
  })

  const notesTab = { id: "notes", title: "Notes" }
  const reportsTab = { id: "reports", title: "Reports panel" }

  const definitions: Entry[] = [
    {
      id: "builtin",
      windowEntry: async () => ({
        default: (ctx: Context) => {
          ctx.add(BuiltinWorkspaceTool, { title: "Notes", icon: "folder", order: 10, enabled: true, open() {} })
          ctx.add(Panel, {
            id: "notes",
            region: "side",
            list: (input) => (input.open.includes("notes") ? [notesTab] : []),
            render: () => text("Notes panel body"),
          })
        },
      }),
    },
    {
      id: "@fixture/reports",
      windowEntry: async () => ({
        default: (ctx: Context) => {
          ctx.add(Page, { id: "reports", title: "Reports", render: () => text("Reports page") })
          ctx.add(MenuItem, {
            menu: "session.panel",
            id: "reports",
            title: "Reports panel",
            icon: "puzzle",
            run: () => ctx.layout.open(WORKSPACE_REPORTS_KEY, session),
          })
          ctx.add(Panel, {
            id: "reports",
            region: "side",
            list: (input) => (input.open.includes("reports") ? [reportsTab] : []),
            render: () => text("Reports panel body"),
          })
        },
      }),
    },
  ]

  const value = { key: "fixture\nreports", id: "", tab: "a", pending: false, location: { directory: "/repo" }, visit: {} }

  // SAFETY: the region and the page renderer pass the session through; the test's plugins read nothing of it.
  // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- see SAFETY above
  const session = value as unknown as MountedSession

  // SAFETY: the side pane's own screen; the test's plugins and pages read nothing of it.
  // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- see SAFETY above
  const screen = {} as unknown as SessionScreen

  function Screen() {
    const opened = layout.opened
    const apis = captured.apis

    if (!apis) throw new Error("The real host did not mount")
    onCleanup(apis.draft(layout))

    const region = createRegion({
      region: "side",
      view: () => session,
      screen,
      tabs: () => ({
        tabs: () => strip().tabs.tabs,
        all: () => strip().tabs.tabs.all,
        active: () => strip().tabs.tabs.active,
        setAll: (all: string[]) => setStrip((state) => ({ ...state, tabs: { tabs: { ...state.tabs.tabs, all } } })),
        setActive: (tab: string | undefined) =>
          setStrip((state) => ({ ...state, tabs: { tabs: { ...state.tabs.tabs, active: tab } } })),
        close: layout.close,
        remap: (rewrite: (tab: string) => string) =>
          setStrip((state) => ({
            ...state,
            tabs: { tabs: { ...state.tabs.tabs, all: state.tabs.tabs.all.map(rewrite) } },
          })),
        target() {},
      }),
      closed: createClosedTabs(),
      open() {},
      side: () => ({ opened, toggle: layout.toggle }),
    })

    const model = createWorkspace({ region, view: () => session, opened })

    const sidebar: PanelSidebar = {
      opened: () => false,
      width: () => 0,
      transition: () => false,
      resize() {},
      toggle() {},
      side: () => "start",
      move() {},
    }

    return (
      <Show when={model} keyed>
        {(workspace) => (
          <>
            <div data-testid="left-menu">
              <WorkspacePageSidebarMenu onOpen={(key) => workspace.open(key)} />
            </div>
            <div data-testid="side" data-open={opened()} data-choosing={workspace.choosing()} style={{ width: "500px", height: "320px", position: "relative" }}>
              <div data-testid="side-chooser" style={{ height: "100%" }}>
                <DraftPaneTabs
                  workspace={workspace}
                  toolbar={<WorkspaceToolbar model={workspace} />}
                  pane={region.pane("side")}
                  region={region}
                  view={session}
                  screen={screen}
                  sidebar={sidebar}
                  preview={() => strip().tabs.preview}
                  target={() => undefined}
                  promote={() => undefined}
                  shown={() => opened() && !workspace.independent()}
                  present={() => true}
                  animate={() => false}
                  placeholder
                />
              </div>
            </div>
            <button type="button" onClick={() => workspace.toggle()}>Open side</button>
            <div data-testid="pages" style={{ position: "relative", height: workspace.independent() ? "120px" : "0px" }}>
              <WorkspacePages model={workspace} />
            </div>
            <div data-testid="page-settings">
              <SettingsInterfacePages />
            </div>
          </>
        )}
      </Show>
    )
  }

  function Conversations(props: ParentProps) {
    const workspace = createConversationWorkspace(() => "fixture", () => true, web)

    // SAFETY: createWorkspace reads only `workspace` of the conversations model.
    // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- see SAFETY above
    const conversations = { workspace } as unknown as ReturnType<typeof createConversations>

    return <ConversationContext.Provider value={conversations}>{props.children}</ConversationContext.Provider>
  }

  const dispose = render(
    () => (
      <ThemeProvider onThemeApplied={() => undefined}>
        <MemoryRouter>
          <Route
            path="*all"
            component={() => (
              <LanguageProvider locale="en">
                <DialogProvider>
                  <DialogLabRuntime>
                    <Conversations>
                      <RealHost
                        definitions={definitions}
                        captured={captured}
                        disabled={() => new Set<string>()}
                        builtins={new Set(["builtin"])}
                      >
                        <Screen />
                      </RealHost>
                    </Conversations>
                  </DialogLabRuntime>
                </DialogProvider>
              </LanguageProvider>
            )}
          />
        </MemoryRouter>
      </ThemeProvider>
    ),
    container,
  )

  return {
    unmount: () => {
      dispose()
      container.remove()
    },
  }
}

/** A workspace with a README and a `src` folder, as a screen's file model lists it. */
const DRAFT_NODES: readonly FileNode[] = [
  { name: "README.md", path: "README.md", absolute: `${DRAFT_DIRECTORY}/README.md`, type: "file", ignored: false },
  { name: "src", path: "src", absolute: `${DRAFT_DIRECTORY}/src`, type: "directory", ignored: false },
]

/**
 * A session-shaped object for a Git project on a branch that is not the default one, so Review offers its Branch
 * scope. Without an `id` it is what a draft's panels receive, with `key` in the draft form; with one, a session there.
 * The server answers every diff and search with nothing.
 */
export function draftContext(input: { id?: string; parity?: boolean }) {
  const clientCalls = {
    vcs: { diff: async () => ({ data: [] }), init: async () => ({}) },
    session: { diff: async () => ({ data: [] }) },
    file: { find: async () => ({ data: [] }) },
  }

  // SAFETY: Review asks the client for diffs and Files for a search; each answers with nothing.
  // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- see SAFETY above
  const client = clientCalls as unknown as ServerRef["client"]

  const dataCalls = {
    listen: () => () => undefined,
    location: {
      vcs: {
        info: () => ({ branch: { current: "feature", default: "main" } }),
        invalidate() {},
        sync: async () => ({}),
      },
      flag: () => input.parity ?? false,
      invalidate() {},
      syncInfo: async () => ({}),
    },
    session: {
      status: () => "idle",
      get: () => undefined,
      message: { list: () => [] },
      invalidate() {},
      sync: async () => ({}),
    },
    project: { invalidate() {}, sync: async () => ({}) },
  }

  // SAFETY: Review listens for the server's events, reads a directory's branch and a session's status, and refreshes
  // the server's records after initializing Git; each answers with nothing.
  // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- see SAFETY above
  const data = dataCalls as unknown as ServerRef["data"]

  const server: ServerRef = {
    id: "http://draft.test",
    name: "Draft",
    url: "http://draft.test",
    client,
    data,
    local: true,
    builtin: true,
    compatible: true,
    connected: true,
  }

  const session = {
    key: `http://draft.test\n${input.id ? "ses_1" : "draft:d_1"}`,
    id: input.id ?? "",
    tab: "draft-tab",
    visit: {},
    server,
    pending: false,
    location: { directory: DRAFT_DIRECTORY },
    project: {
      id: "draft-project",
      worktree: DRAFT_DIRECTORY,
      canonical: DRAFT_DIRECTORY,
      vcs: "git",
      worktrees: [],
      sandboxes: [],
    },
    listedProject: { worktree: DRAFT_DIRECTORY, name: "Draft project" },
    directory: DRAFT_DIRECTORY,
    local: true,
    background: [],
  }

  // SAFETY: every field a panel reads holds a real value for the draft's directory; the project lists only what a
  // panel reads of it.
  // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- see SAFETY above
  return session as unknown as MountedSession
}

/** A screen over the draft's workspace: its file model lists `DRAFT_NODES`, and every call is recorded in `calls`. */
export function draftScreen(input: { calls: string[] }): SessionScreen {
  const file: Files = {
    root: DRAFT_DIRECTORY,
    ready: () => true,
    resolve: (path) => path,
    absolute: () => false,
    get: () => undefined,
    missing: () => false,
    sync: async (path) => void input.calls.push(`sync ${path}`),
    unwatch: () => undefined,
    exists: async () => false,
    search: async () => [],
    selection: { get: () => null, set: () => undefined },
    scroll: { get: () => ({}), set: () => undefined },
    tree: {
      list: (path) => (path === "" ? DRAFT_NODES : []),
      state: () => ({ expanded: true, loaded: true }),
      sync: async (path) => void input.calls.push(`tree ${path}`),
      expand: () => undefined,
      collapse: () => undefined,
    },
  }

  const comment: Comments = {
    list: () => [],
    add: (value) => ({ id: "c_1", time: 0, file: value.file, selection: value.selection, comment: value.comment }),
    update() {},
    remove() {},
    focus: { current: () => null, set() {} },
    active: { current: () => null, set() {} },
  }

  const composer: Composer = {
    text: () => "",
    insert: (text) => void input.calls.push(`insert ${text}`),
    setText: (text) => void input.calls.push(`setText ${text}`),
    model: () => undefined,
    setModel: () => false,
    setVariant: () => false,
    attach: (part) => void input.calls.push(`attach ${part.type}`),
    quotable: () => false,
    focus: () => void input.calls.push("focus"),
    update: (id) => void input.calls.push(`update ${id}`),
    detach: (id) => void input.calls.push(`detach ${id}`),
    delivery: () => undefined,
    send: () => undefined,
    focused: () => false,
  }

  return { file, comment, composer }
}

/** Fixtures this page mounted and have not unmounted yet, oldest first. */
const mountedFixtures: (() => void)[] = []

/** A view that shows a label, for a test plugin's panel. */
export const text = (value: string) => <div>{value}</div>

/** Unmounts every fixture this page still shows, as a route change unmounts the draft screen. */
export function unmountMounted() {
  mountedFixtures.splice(0).forEach((dispose) => dispose())
}

/**
 * Mounts the real host and HostApis, and the draft screen's side region over a real draft tab: its toggle, the
 * panels that opt into drafts, and the strip the layout API acts on. It mounts inside the Lab runtime, which provides
 * the shell's tabs and also the app's own plugin root; the host under test is the inner one. The draft is
 * `draftContext()` in a workspace `draftScreen()` serves. `tabs()` lists the strip's tab keys, whether or not the
 * region is open, and `calls` records what the panels ask of the screen.
 */
export function mountDraftRegion(input: { definitions: readonly Entry[]; session?: MountedSession }) {
  const container = document.createElement("div")
  container.dataset.testid = "draft-region"
  container.style.cssText = "display:flex;flex-direction:row;gap:8px;width:960px;height:520px"
  document.body.appendChild(container)
  const captured: Captured = {}
  const calls: string[] = []
  const session = input.session ?? draftContext({})
  const screen = draftScreen({ calls })
  const regions: ReturnType<typeof createDraftRegion>[] = []
  const hosts: PluginHost[] = []

  function Capture() {
    hosts.push(usePluginHost())

    return null
  }

  function Stage(props: { draftID: string }) {
    const side = createDraftRegion({ draftID: props.draftID, view: () => session, screen })
    regions.push(side)

    return (
      <>
        <div data-testid="draft-prompt" style={{ flex: "1 1 0px", "min-width": "0", position: "relative" }}>
          <div data-slot="session-review-toggle">
            <button
              type="button"
              aria-label="Toggle review"
              aria-expanded={side.opened()}
              aria-controls="review-panel"
              style={{ width: "36px", height: "36px" }}
              onClick={() => side.region.toggle()}
            />
          </div>
        </div>
        <DraftSideRegion region={side} />
      </>
    )
  }

  function Region(props: { draftID: string }) {
    const apis = captured.apis

    if (!apis) throw new Error("The real host did not mount")

    // SAFETY: the draft region reads `sidebar` and `draft` alone, `draft` and `draftView` reach the real HostApis,
    // and `transferDraft` runs the panels' transfer through the host under test.
    // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- see SAFETY above
    const attachment = {
      sidebar: () => () => undefined,
      draft: (value: DraftLayout) => apis.draft(value),
      draftView: (value: MountedSession) => apis.draftView(value),
      transferDraft: (from: SessionRef, to: SessionRef | undefined) => {
        const host = hosts[0]

        if (host) transferDraftPanels(host, from, to)
      },
    } as unknown as ReturnType<typeof usePluginAttachment>

    return (
      <PluginAttachmentProvider value={attachment}>
        <Stage draftID={props.draftID} />
      </PluginAttachmentProvider>
    )
  }

  function Screen() {
    const tabs = useTabs()
    const [draftID, setDraftID] = createSignal<string>()

    // Closing the draft tab destroys its memory, as abandoning or promoting it does in the app.
    captured.discard = () => {
      const index = tabs.store.findIndex((tab) => tab.type === "draft")

      if (index !== -1) tabs.closeTab(index)
    }

    // The region's state belongs to a draft tab, as it does in the app.
    onMount(
      () =>
        void tabs
          .newDraft({ server: ServerConnection.key(LAB_SERVER), directory: session.directory })
          .then((tab) => setDraftID(tab.draftID)),
    )

    return (
      <Show when={draftID()} keyed>
        {(id) => <Region draftID={id} />}
      </Show>
    )
  }

  const dispose = render(
    () => (
      <ThemeProvider onThemeApplied={() => undefined}>
        <LanguageProvider locale="en">
          <PlatformProvider value={web}>
            <DialogProvider>
              {/* The Lab runtime renders the app's plugin root too, so the host under test sits inside it. */}
              <DialogLabRuntime>
                <RealHost definitions={input.definitions} captured={captured} mounted={standIn({})}>
                  <Capture />
                  <Screen />
                </RealHost>
              </DialogLabRuntime>
            </DialogProvider>
          </PlatformProvider>
        </LanguageProvider>
      </ThemeProvider>
    ),
    container,
  )

  const unmount = () => {
    dispose()
    container.remove()
    mountedFixtures.splice(mountedFixtures.indexOf(unmount), 1)
  }

  mountedFixtures.push(unmount)

  return {
    container,
    /** What the panels asked of the draft's screen. */
    calls,
    /** The tab keys of the strip, in order. */
    tabs: () => regions[0]?.region.pane("side").keys() ?? [],
    opened: () => regions[0]?.opened() ?? false,
    status: (id: string) => hosts[0]?.status(id),
    /** The error that failed a plugin, if one did. */
    failure: (id: string) => hosts[0]?.failure(id)?.error,
    toggle: () => regions[0]?.region.toggle(),
    select: (key: string) => regions[0]?.region.select(key),
    /** Closes the draft tab, destroying its memory as a discard or a completed promotion does. */
    discardDraft: () => captured.discard?.(),
    unmount,
  }
}

/** Lists what the side region's panels return for a session whose strip stores nothing. */
export function mountRegionEntries(input: {
  definitions: readonly Entry[]
  session: MountedSession
  screen: SessionScreen
}) {
  const container = document.createElement("div")
  document.body.appendChild(container)
  const captured: Captured = {}
  const regions: ReturnType<typeof createRegion>[] = []
  const hosts: PluginHost[] = []

  function Region() {
    const host = usePluginHost()
    hosts.push(host)

    const region = createRegion({
      region: "side",
      view: () => input.session,
      screen: input.screen,
      tabs: () => ({
        tabs: () => ({ all: [] }),
        all: () => [],
        active: () => undefined,
        setAll() {},
        setActive() {},
        close() {},
        remap() {},
        target() {},
      }),
      closed: createClosedTabs(),
      open() {},
      side: () => ({ opened: () => false, toggle() {} }),
    })

    regions.push(region)

    return null
  }

  const dispose = render(
    () => (
      <ThemeProvider onThemeApplied={() => undefined}>
        <LanguageProvider locale="en">
          <PlatformProvider value={web}>
            <DialogProvider>
              <RealHost definitions={input.definitions} captured={captured} mounted={standIn({})}>
                <Region />
              </RealHost>
            </DialogProvider>
          </PlatformProvider>
        </LanguageProvider>
      </ThemeProvider>
    ),
    container,
  )

  const unmount = () => {
    dispose()
    container.remove()
    mountedFixtures.splice(mountedFixtures.indexOf(unmount), 1)
  }

  mountedFixtures.push(unmount)

  return {
    entries: () => regions[0]?.entries().map((entry) => entry.key) ?? [],
    status: (id: string) => hosts[0]?.status(id),
    unmount,
  }
}
