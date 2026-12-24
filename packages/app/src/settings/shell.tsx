import { useDialog } from "@opencode/ui/context/dialog"
import { Dialog, DialogTitle } from "@opencode/ui/dialog"
import { Icon } from "@opencode/ui/icon"
import { SelectContentClass } from "@opencode/ui/select"
import { Tabs } from "@opencode/ui/tabs"
import { createEffect, createMemo, For, on, onCleanup, onMount, Show, Switch, Match, type Accessor } from "solid-js"
import { createStore } from "solid-js/store"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { useTabs } from "@/shell/tabs/tabs"
import { useCommand } from "@/shell/commands/command"
import { useGlobal, useServerCtx } from "@/runtime/server/runtime"
import { ServerConnection } from "@/runtime/server/registry"
import type { LocalProject } from "@/shell/state/layout"
import { DialogServer } from "@/servers/connect/dialog"
import { LocationProvider } from "@/workspaces/location"
import { SettingsGeneral } from "./general/general"
import { SettingsAppearance } from "./appearance/appearance"
import { experimentalSettingsAvailable, SettingsExperimental } from "./experimental/experimental"
import { SettingsKeybinds } from "./keybinds/keybinds"
import { SettingsNotifications } from "./notifications/notifications"
import { SettingsProviders } from "./providers/providers"
import { SettingsProviderModels } from "./providers/combined"
import { SettingsArchives } from "./archives/archives"
import { SettingsInterfacePages } from "./interface-pages"
import { SettingsModels } from "./models/models"
import { SettingsServerGeneral, SettingsServerList } from "./servers/servers"
import { SettingsServerSwitcher } from "./servers/switcher"
import { SettingsServerUnavailable } from "./servers/unavailable"
import { useSettingsServers, useSettingsServersLoaded } from "./servers/inventory"
import { serverPagesConnection } from "./servers/machine"
import { SettingsWorkspaces } from "./workspaces/workspaces"
import { useWorkspacesPrefetch } from "./workspaces/queries"
import { SettingsProjects } from "./workspaces/projects"
import { SettingsExtensions } from "./providers/extensions"
import { SettingsAbout } from "./about/about"
import { SettingsServerDataScope } from "./server-scope"
import { SettingsNavigation, SettingsPanel, type SettingsNavGroup } from "./navigation"
import { SettingsProjectGeneral } from "./workspaces/project"
import { ProjectLanguageServers, ProjectSettingsExtensions } from "./workspaces/project-extensions"
import { useSettingsSurface } from "./surface"
import { settingsViewRedirect } from "./route"
import { isStandalonePage, pageIcons, pageLabels } from "./pages"
import { PluginSettingsPages, PluginSettingsSections } from "@/runtime/plugin/settings-page-view"
import { PhoneSettings } from "./phone"
import { HubPairing } from "@/phone-hub"
import "@/settings/settings.css"
import "./desktop.css"

const rootClientTabs = [
  { value: "general", icon: pageIcons.general, label: "settings.tab.preferences" },
  { value: "appearance", icon: pageIcons.appearance, label: "settings.general.section.appearance" },
  { value: "notifications", icon: pageIcons.notifications, label: "settings.tab.notifications" },
  { value: "shortcuts", icon: pageIcons.shortcuts, label: "settings.tab.shortcuts" },
] as const

const serverTabs = [
  { value: "providers", icon: pageIcons.providers, label: "settings.providers.title" },
  { value: "models", icon: pageIcons.models, label: "settings.models.title" },
  { value: "extensions", icon: pageIcons.extensions, label: "settings.tab.extensions" },
  { value: "projects", icon: pageIcons.projects, label: "settings.tab.projects" },
  { value: "workspaces", icon: pageIcons.workspaces, label: "settings.tab.workspaces" },
] as const

// The heading of each per-server page, which its unreachable state keeps.
const serverPages = {
  archives: { title: pageLabels.archives, description: "settings.archives.description" },
  interfacePages: { title: pageLabels.interfacePages, description: "settings.extensions.description" },
  providers: { title: "settings.providers.title", description: "settings.providers.description" },
  models: { title: "settings.models.title", description: "settings.models.description" },
  extensions: { title: "settings.tab.extensions", description: "settings.extensions.description" },
  projects: { title: "settings.projects.title", description: "settings.projects.description" },
  workspaces: { title: "settings.tab.workspaces", description: "settings.workspaces.description" },
} as const

const experimentalTab = [
  { value: "experimental", icon: pageIcons.experimental, label: "settings.tab.experimental" },
] as const

const aboutTab = [{ value: "about", icon: pageIcons.about, label: "settings.tab.about" }] as const

const nestedProjectTabs = [
  { value: "general", icon: pageIcons.projects, label: "settings.general.section.general" },
  { value: "workspaces", icon: pageIcons.workspaces, label: "settings.tab.workspaces" },
  { value: "extensions", icon: pageIcons.extensions, label: "settings.tab.extensions" },
] as const

export function SettingsDialog() {
  const language = useLanguage()
  const surface = useSettingsSurface()

  // A standalone page is titled with its own name; the other settings dialogs keep the Settings title.
  const title = () => {
    const tab = surface.view().tab

    if (tab === "servers") return language.t("settings.desktop.computers")

    if (tab === "extensions") return language.t("settings.desktop.customize")

    return surface.plugins.pages().find((item) => item.value.id === tab)?.value.title ?? language.t("settings.phone.title")
  }

  return (
    <Dialog size="x-large" variant="settings" containerClass="bean-settings-dialog">
      <div class="sr-only">
        <DialogTitle>{title()}</DialogTitle>
      </div>
      <SelectContentClass.Provider value="bean-settings-options">
        <SettingsScreen />
      </SelectContentClass.Provider>
    </Dialog>
  )
}

export function SettingsScreen() {
  const command = useCommand()
  const surface = useSettingsSurface()
  const language = useLanguage()
  const platform = usePlatform()
  const dialog = useDialog()
  const servers = useSettingsServers()
  const loaded = useSettingsServersLoaded()
  const global = useGlobal()
  // Keep an open settings page (including its search and selection) when the window is resized.
  const mobile = platform.platform === "web" && window.matchMedia("(max-width: 767px)").matches
  let root: HTMLDivElement | undefined

  onMount(() => {
    root?.focus({ preventScroll: true })
    onCleanup(surface.search.attach(root!))
  })
  createEffect(() => surface.search.sync(surface.view()))
  createEffect(
    on(
      createMemo(() => surface.view().type),
      () =>
        queueMicrotask(() => {
          const target = surface.search.expanded()
            ? root?.querySelector<HTMLInputElement>(".settings-search input")
            : root

          target?.focus({ preventScroll: true })
        }),
      { defer: true },
    ),
  )

  const connection = (key: string) => servers().find((item) => item.key === key)

  const project = (server: ServerConnection.Any, directory: string) =>
    global
      .serverCtx(ServerConnection.key(server))
      ?.projects.list()
      .find((item) => item.worktree === directory)

  const targetServer = createMemo(() => {
    const view = surface.view()

    if (view.type !== "project") return undefined
    const server = connection(view.server)

    return server && serverPagesConnection(server.availability)
  })

  const targetProject = createMemo(() => {
    const view = surface.view()
    const server = targetServer()

    if (view.type !== "project" || !server) return undefined

    return project(server, view.project)
  })

  createEffect(() => {
    const view = surface.view()

    if (surface.desktop()) {
      if (view.type === "root" && view.tab === "models") return surface.replace({ ...view, tab: "providers" })

      if (view.tab === "workspaces" || view.tab === "experimental")
        return surface.replace({ ...view, tab: "general", target: undefined })
    }

    const next = settingsViewRedirect({
      view,
      loaded: loaded(),
      servers: servers().map((item) => ({ key: item.key, availability: item.availability.status })),
    })

    if (next) surface.replace(next)
  })

  return (
    <div
      ref={root}
      data-testid="settings-screen"
      data-bean-settings={surface.desktop() || undefined}
      data-focus-scope
      class="settings-screen"
      classList={{ "phone-settings-screen": mobile }}
      tabIndex={-1}
      onKeyDown={(event) => {
        // App-wide keybindings are suspended inside a modal.
        if (surface.overlay() && !event.defaultPrevented && command.matches("settings.search.focus", event)) {
          event.preventDefault()
          command.trigger("settings.search.focus")

          return
        }

        if (event.key !== "Escape" || event.defaultPrevented || dialog.active) return
        event.preventDefault()

        if (mobile && surface.addingDevice()) return surface.leaveDevicePage()

        surface.search.escape()
      }}
    >
      <Show when={surface.desktop() && !platform.settingsWindow}>
        <button class="bean-settings-close" type="button" aria-label={language.t("common.close")} onClick={surface.close}>
          <Icon name="close" />
        </button>
      </Show>
      <Switch>
        <Match when={mobile && surface.addingDevice()}>
          <HubPairing onPaired={surface.leaveDevicePage} />
        </Match>
        <Match when={mobile}>
          <PhoneSettings onAddDevice={surface.addDevice} />
        </Match>
        <Match when={surface.desktop() || surface.view().type === "root"}>
          <RootSettings project={targetProject()} />
        </Match>
        <Match when={surface.view().type === "project"}>
          <Show when={targetServer()} keyed>
            {(server) => (
              <Show when={targetProject()}>{(project) => <ProjectSettings server={server} project={project()} />}</Show>
            )}
          </Show>
        </Match>
      </Switch>
    </div>
  )
}

function RootSettings(props: { project?: LocalProject }) {
  const language = useLanguage()
  const platform = usePlatform()
  const dialog = useDialog()
  const surface = useSettingsSurface()
  const inventory = useSettingsServers()

  const [state, setState] = createStore<{ worktreeFilterReset: number; modelProvider: string | undefined }>({
    worktreeFilterReset: 0,
    modelProvider: undefined,
  })

  const multiple = createMemo(() => inventory().length > 1)

  // The selected server while its pages can load; an unreachable one shows its pages' unavailable state instead.
  const reachable = createMemo(() => {
    const entry = surface.server()

    return entry && serverPagesConnection(entry.availability)
  })

  const prefetchWorkspaces = useWorkspacesPrefetch(reachable)
  const activeDirectory = useSettingsDirectory(reachable)
  createEffect(() => {
    const view = surface.view()

    if (view.type !== "root") return

    if (view.tab === "experimental" && !experimentalSettingsAvailable) surface.open("general")
  })

  const selectServer = (server: ServerConnection.Any) => surface.selectServer(ServerConnection.key(server))

  const addServer = () => void dialog.push(() => <DialogServer mode="add" onSave={selectServer} />)

  const pluginTabs = (include: (page: { id: string; group?: "about" }) => boolean) =>
    surface.plugins
      .pages()
      .filter((item) => include(item.value))
      .map((item) => ({ value: item.value.id, icon: item.value.icon ?? pageIcons.extensions, label: item.value.title }))

  const standalone = createMemo(() => surface.view().type === "root" && isStandalonePage(surface.view().tab))

  const groups = createMemo<SettingsNavGroup[]>(() => {
    const client = rootClientTabs.map((item) => ({ ...item, label: language.t(item.label) }))

    if (surface.desktop()) {
      // Each standalone page is the only item in its dialog, so its header names it.
      if (standalone()) {
        const pages: SettingsNavGroup["items"] = [
          { value: "extensions", icon: pageIcons.extensions, label: language.t("settings.desktop.customize") },
          { value: "servers", icon: "monitor", label: language.t("settings.desktop.computers") },
          ...pluginTabs((page) => page.id === "pairing"),
        ]

        return [{ items: pages.filter((item) => item.value === surface.view().tab) }]
      }

      return [
        { items: [...client, { value: "archives", icon: pageIcons.archives, label: language.t(pageLabels.archives) }] },
        {
          items: [
            { value: "providers", icon: pageIcons.providers, label: language.t("settings.providerModels.title") },
            { value: "interfacePages", icon: pageIcons.interfacePages, label: language.t(pageLabels.interfacePages) },
            { value: "projects", icon: pageIcons.projects, label: language.t(pageLabels.projects) },
          ],
        },
        {
          items: [
            ...pluginTabs((page) => page.id !== "pairing"),
            { value: "about", icon: pageIcons.about, label: language.t(pageLabels.about) },
          ],
        },
      ]
    }

    return [
      { items: client },
      {
        items: [
          ...serverTabs.map((item) => ({
            ...item,
            label: language.t(item.label),
            onPrefetch: item.value === "workspaces" ? prefetchWorkspaces : undefined,
          })),
          {
            value: "servers",
            icon: pageIcons.servers,
            label: language.t(multiple() ? "settings.tab.servers" : pageLabels.servers),
          },
          // Pairing is a built-in plugin page, but it belongs with Servers rather than with other plugins' pages.
          ...pluginTabs((page) => page.id === "pairing"),
        ],
      },
      { items: pluginTabs((page) => !page.group && page.id !== "pairing") },
      {
        items: [
          ...pluginTabs((page) => page.group === "about"),
          ...(experimentalSettingsAvailable
            ? experimentalTab.map((item) => ({ ...item, label: language.t(item.label) }))
            : []),
          ...aboutTab.map((item) => ({ ...item, label: language.t(item.label) })),
        ],
      },
    ].filter((group) => group.items.length > 0)
  })

  const change = (value: string) => {
    if (value === "workspaces") setState("worktreeFilterReset", (current) => current + 1)
    surface.select(value)
  }

  return (
    <SettingsNavigation
      value={surface.view().type === "project" ? "projects" : surface.view().tab}
      groups={groups()}
      backLabel={language.t("settings.backToApp")}
      hideBack={platform.settingsWindow}
      onBack={() => surface.close()}
      onChange={change}
    >
      <SettingsPanel value="general">
        <SettingsGeneral />
      </SettingsPanel>
      <SettingsPanel value="appearance">
        <SettingsAppearance />
      </SettingsPanel>
      <SettingsPanel value="notifications">
        <SettingsNotifications />
      </SettingsPanel>
      <SettingsPanel value="shortcuts">
        <SettingsKeybinds active={surface.view().tab === "shortcuts"} />
      </SettingsPanel>
      <PluginSettingsPages />
      <SettingsPanel value="experimental">
        <SettingsExperimental />
      </SettingsPanel>
      <SettingsPanel value="about" class="settings-about">
        <SettingsAbout active={surface.view().tab === "about"} desktop={surface.desktop()} />
      </SettingsPanel>
      <Show
        when={reachable()}
        keyed
        fallback={
          <Show when={surface.server()}>
            {(entry) => (
              <For each={surface.desktop() ? [...serverTabs, { value: "archives" as const }, { value: "interfacePages" as const }] : serverTabs}>
                {(item) => (
                  <SettingsPanel value={item.value}>
                    <SettingsServerUnavailable
                      entry={entry()}
                      title={language.t(serverPages[item.value].title)}
                      description={language.t(serverPages[item.value].description)}
                      headerAction={<SettingsServerSwitcher />}
                      onManage={() => surface.openServers(entry().key)}
                      onServerChange={selectServer}
                    />
                  </SettingsPanel>
                )}
              </For>
            )}
          </Show>
        }
      >
        {(server) => (
          <SettingsServerDataScope server={server}>
            <SettingsPanel value="archives">
              <SettingsArchives headerAction={<SettingsServerSwitcher />} />
            </SettingsPanel>
            <SettingsPanel value="interfacePages">
              <SettingsInterfacePages headerAction={<SettingsServerSwitcher />} />
            </SettingsPanel>
            <SettingsPanel value="providers">
              <Show when={!surface.desktop()} fallback={
                <SettingsProviderModels directory={activeDirectory()} headerAction={<SettingsServerSwitcher />} />
              }>
              <SettingsProviders
                directory={undefined}
                headerAction={<SettingsServerSwitcher />}
              />
              </Show>
            </SettingsPanel>
            <SettingsPanel value="models">
              <SettingsModels
                active={surface.view().tab === "models"}
                directory={activeDirectory()}
                provider={state.modelProvider}
                headerAction={<SettingsServerSwitcher />}
                onConsumeTarget={() => setState("modelProvider", undefined)}
              />
            </SettingsPanel>
            <SettingsPanel value="extensions">
              <SettingsExtensions
                customize={surface.desktop()}
                directory={activeDirectory()}
                subtab={surface.view().subtab}
                headerAction={<SettingsServerSwitcher />}
                onSubtab={(value) => surface.subtab(value)}
              />
            </SettingsPanel>
            <SettingsPanel value="projects">
              <Show when={props.project} keyed fallback={
              <SettingsProjects
                server={server}
                active={surface.view().tab === "projects"}
                headerAction={<SettingsServerSwitcher />}
                onOpenProject={(project) =>
                  surface.openProject({
                    server: ServerConnection.key(server),
                    project: project.worktree,
                  })
                }
              />
              }>
                {(project) => <ProjectSettings server={server} project={project} />}
              </Show>
            </SettingsPanel>
            <SettingsPanel value="workspaces">
              <SettingsWorkspaces
                activeDirectory={activeDirectory()}
                resetProjectFilter={() => state.worktreeFilterReset}
                headerAction={<SettingsServerSwitcher />}
              />
            </SettingsPanel>
          </SettingsServerDataScope>
        )}
      </Show>
      <SettingsPanel value="servers" class="settings-devices">
        <Show
          when={multiple() || surface.desktop() ? undefined : inventory()[0]}
          fallback={
            <SettingsServerList
              title={surface.desktop() ? language.t("settings.desktop.computers") : undefined}
              servers={inventory()}
              selected={surface.server()?.key}
              onAddServer={addServer}
              onServerChange={selectServer}
            />
          }
        >
          {(entry) => <SettingsServerGeneral entry={entry()} onAddServer={addServer} />}
        </Show>
        <Show when={surface.desktop()}>
          <PluginSettingsSections page="servers" />
        </Show>
      </SettingsPanel>
    </SettingsNavigation>
  )
}

function ProjectSettings(props: { server: ServerConnection.Any; project: LocalProject }) {
  const language = useLanguage()
  const surface = useSettingsSurface()
  const activeDirectory = useSettingsDirectory(() => props.server)

  const prefetchWorkspaces = useWorkspacesPrefetch(
    () => props.server,
    () => props.project.id,
  )

  const groups: SettingsNavGroup[] = [
    {
      items: nestedProjectTabs.map((item) => ({
        ...item,
        label: language.t(item.label),
        onPrefetch: item.value === "workspaces" ? prefetchWorkspaces : undefined,
      })),
    },
  ]

  return (
    <SettingsServerDataScope server={props.server} directory={props.project.worktree}>
      <LocationProvider directory={props.project.worktree}>
        <Show when={!surface.desktop()} fallback={
          <div class="bean-project" data-scrollable>
            <button type="button" class="settings-back" onClick={surface.back}>
              <Icon name="arrow-left" />{language.t("settings.backToProjects")}
            </button>
            <h2 class="settings-tab-title">{props.project.name ?? props.project.worktree}</h2>
            <Tabs
              variant="pill"
              value={surface.view().tab !== "extensions" ? "general" : surface.view().subtab === "lsps" ? "lsps" : "interfacePages"}
              onChange={(tab) => surface.replace({
                type: "project",
                project: props.project.worktree,
                server: ServerConnection.key(props.server),
                tab: tab === "general" ? "general" : "extensions",
                subtab: tab === "lsps" ? "lsps" : undefined,
              })}
            >
              <Tabs.List>
                <Tabs.Trigger value="general">{language.t("settings.general.section.general")}</Tabs.Trigger>
                <Tabs.Trigger value="interfacePages">{language.t(pageLabels.interfacePages)}</Tabs.Trigger>
                <Tabs.Trigger value="lsps">{language.t("settings.desktop.languages")}</Tabs.Trigger>
              </Tabs.List>
              <Tabs.Content value="general">
                <SettingsProjectGeneral
                  server={props.server}
                  project={props.project}
                  onOpenServer={() => surface.openServers(ServerConnection.key(props.server))}
                />
              </Tabs.Content>
              <Tabs.Content value="interfacePages"><SettingsInterfacePages project /></Tabs.Content>
              <Tabs.Content value="lsps"><ProjectLanguageServers /></Tabs.Content>
            </Tabs>
          </div>
        }>
        <SettingsNavigation
          value={surface.view().tab}
          groups={groups}
          backLabel={language.t("settings.backToProjects")}
          onBack={() => surface.back()}
          onChange={(value) => surface.select(value)}
        >
          <SettingsPanel value="general">
            <SettingsProjectGeneral
              server={props.server}
              project={props.project}
              onOpenServer={() => surface.openServers(ServerConnection.key(props.server))}
            />
          </SettingsPanel>
          <SettingsPanel value="workspaces">
            <SettingsWorkspaces projectID={props.project.id} activeDirectory={activeDirectory()} />
          </SettingsPanel>
          <SettingsPanel value="extensions">
            <ProjectSettingsExtensions subtab={surface.view().subtab} onSubtab={(value) => surface.subtab(value)} />
          </SettingsPanel>
        </SettingsNavigation>
        </Show>
      </LocationProvider>
    </SettingsServerDataScope>
  )
}

function useSettingsDirectory(server: Accessor<ServerConnection.Any | undefined>) {
  const surface = useSettingsSurface()
  const tabs = useTabs()
  const serverCtx = useServerCtx(server)

  return createMemo(() => {
    const current = server()

    if (!current) return undefined
    const key = ServerConnection.key(current)
    const route = surface.route()

    if (route.type === "session" && route.server === key)
      return serverCtx()?.data.session.get(route.sessionId)?.location.directory

    if (route.type !== "draft") return undefined
    const draft = tabs.store.find((item) => item.type === "draft" && item.draftID === route.draftID)

    return draft?.type === "draft" && draft.server === key ? draft.directory : undefined
  })
}
