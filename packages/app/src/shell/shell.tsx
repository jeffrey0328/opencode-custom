import { Title } from "@solidjs/meta"
import { createEffect, createMemo, on, Show, Suspense, type ParentProps } from "solid-js"
import { createWindowSize } from "@solid-primitives/resize-observer"
import { createStore } from "solid-js/store"
import { createMediaQuery } from "@solid-primitives/media"
import { ResizeHandle } from "@opencode/ui/resize-handle"
import { setDeskIcons } from "@opencode/ui/icon"
import { WorkspaceResizeHandle } from "@/shell/workspace-resize-handle"
import { useDialog } from "@opencode/ui/context/dialog"
import { closeImagePreviews } from "@opencode/ui/image-preview"
import { prefersReducedMotion } from "@opencode/ui/motion"
import { Titlebar } from "@/shell/titlebar/titlebar"
import { ConversationSidebar } from "@/shell/conversation-sidebar"
import { ConversationContext, createConversations } from "@/shell/conversations"
import { useCurrentRoute } from "@/shell/state/layout"
import { usePlatform } from "@/runtime/platform/platform"
import { ToastRegion } from "@/shell/notifications/toast"
import { createTipToasts } from "@/tips/model"
import { phoneHub } from "@/runtime/platform/phone-hub"
import { appName } from "@/runtime/platform/brand"
import { useDeepLinks } from "@/shell/deep-links/deep-links"
import { UploadToastHost } from "@/composer/attachments/uploads"
import { useSettingsSurface } from "@/settings/surface"
import { useSettings } from "@/settings/model"
import { PluginServerCover } from "@/runtime/plugin/server-shell"
import { PluginSlot } from "@/runtime/plugin/render"
import { COMMAND_SEARCH_ID, useCommand } from "@/shell/commands/command"
import { useLanguage } from "@/runtime/i18n/language"
import {
  CollapsedSidebarToggle,
  collapsedSidebarToggleEnd,
  measureSidebarToggles,
  paintCollapsedSlots,
} from "@/shell/sidebar-toggle"
import { createPanelMotion, guardClosingFocus, panelOpacity, setPanelResizing } from "@/shell/panel-motion"
import { createSidebarPeek } from "@/shell/sidebar-peek"
import { windowDragEnabled } from "@/session/header/drag-area"

type SidebarPose = { closed: number; peek: number | undefined }

export const sidebarToggleCommand = { id: "sidebar.toggle", keybind: "mod+shift+b" }

export default function Layout(props: ParentProps) {
  const platform = usePlatform()
  const settings = useSettings()

  createEffect(() => {
    const on = settings.appearance.conversationSidebar()

    setDeskIcons(on)
    // Menus, popovers and dialogs portal outside the shell, so the layout's motion rules key off the document.
    document.documentElement.toggleAttribute("data-desk", on)
    document.documentElement.toggleAttribute("data-desktop", platform.platform === "desktop")
  })

  if (platform.settingsWindow) return <SettingsWindowShell>{props.children}</SettingsWindowShell>

  return (
    <Show when={settings.appearance.conversationSidebar()} fallback={<MainShell>{props.children}</MainShell>}>
      <MainShell>{props.children}</MainShell>
    </Show>
  )
}

const settingsMacTitlebarHeight = 42

const settingsWindowsTitlebarHeight = 44

const settingsWindowsControlsBaseWidth = 138

const settingsMinTitlebarZoom = 0.25

function SettingsWindowShell(props: ParentProps) {
  const platform = usePlatform()
  const command = useCommand()
  const language = useLanguage()

  const mac = createMemo(() => platform.platform === "desktop" && platform.os === "macos")
  const windows = createMemo(() => platform.platform === "desktop" && platform.os === "windows")
  const customTitlebar = createMemo(() => windowDragEnabled(platform))
  const zoom = () => platform.webviewZoom?.() ?? 1
  const titlebarZoom = () => (windows() ? Math.max(zoom(), settingsMinTitlebarZoom) : zoom())
  const windowsControlsWidth = () => `${settingsWindowsControlsBaseWidth / Math.max(titlebarZoom(), 1)}px`

  createEffect(() => {
    if (!mac()) return
    void platform.setTrafficLightsPosition?.({ x: 14, y: 14 })
  })

  command.register("settings-window", () => [
    {
      id: "settings.window.close",
      title: language.t("desktop.menu.closeWindow"),
      category: language.t("command.category.settings"),
      keybind: "mod+w",
      hidden: true,
      onSelect: () => {
        if (platform.platform === "desktop") {
          void platform.runDesktopMenuAction?.("window.close")

          return
        }

        window.close()
      },
    },
  ])

  return (
    <div
      data-slot="settings-window-shell"
      class="relative bg-v2-background-bg-deep flex-1 min-h-0 min-w-0 flex flex-col select-none [&_input]:select-text [&_textarea]:select-text [&_[contenteditable]]:select-text"
      style={{
        "--shell-inline-inset": "8px",
        "--shell-top-inset": customTitlebar() ? "0px" : "8px",
        "--shell-bottom-inset": "8px",
      }}
    >
      <Title>{`${language.t("sidebar.settings")} · ${appName}`}</Title>
      <Show when={customTitlebar()}>
        <header
          data-slot="settings-window-titlebar"
          class="shrink-0 relative flex items-center bg-v2-background-bg-deep select-none"
          classList={{
            "justify-center px-24": mac(),
            "justify-start ps-3.5": windows(),
          }}
          style={{
            height: mac() ? `${settingsMacTitlebarHeight / zoom()}px` : undefined,
            "min-height": windows()
              ? `env(titlebar-area-height, ${settingsWindowsTitlebarHeight / Math.min(titlebarZoom(), 1)}px)`
              : undefined,
            width: windows() ? `env(titlebar-area-width, calc(100vw - ${windowsControlsWidth()}))` : undefined,
            "max-width": windows() ? `env(titlebar-area-width, calc(100vw - ${windowsControlsWidth()}))` : undefined,
            "margin-right": windows() ? "auto" : undefined,
          }}
          data-tauri-drag-region
        >
          <span class="pointer-events-none truncate text-[13px] font-medium leading-[var(--line-height-compact)] text-v2-text-text-muted">
            {language.t("sidebar.settings")}
          </span>
        </header>
      </Show>
      <main class="flex-1 min-h-0 min-w-0 overflow-x-hidden flex flex-col items-start contain-content">
        <PluginServerCover>
          <Suspense>{props.children}</Suspense>
        </PluginServerCover>
      </main>
      <ToastRegion />
    </div>
  )
}

function MainShell(props: ParentProps) {
  const platform = usePlatform()
  const settings = useSettingsSurface()
  const preferences = useSettings()
  const command = useCommand()
  const language = useLanguage()
  const dialog = useDialog()
  const narrow = createMediaQuery("(max-width: 767px)")
  const conversationSidebar = preferences.appearance.conversationSidebar
  const conversations = conversationSidebar() ? createConversations() : undefined
  const mobile = () => narrow() && !conversationSidebar()
  const drawer = () => narrow() && conversationSidebar()
  const size = createWindowSize()

  const maxWidth = () =>
    conversationSidebar()
      ? Math.max(
          drawer() ? 0 : 240,
          Math.min(
            388,
            drawer()
              ? size.width - 56
              : size.width - 448 - (conversations?.workspace.rightOpen() ? conversations.workspace.right() : 0),
          ),
        )
      : 640

  const width = () => Math.min(conversations?.workspace.left() ?? state.tabsWidth, maxWidth())
  const sidebarOpen = () => conversations?.sidebarOpen() ?? preferences.appearance.sidebarOpen()

  const setSidebarOpen = (open: boolean) =>
    conversations ? conversations.setSidebarOpen(open) : preferences.appearance.setSidebarOpen(open)

  const route = useCurrentRoute()
  createEffect(
    on(route, () => {
      if (drawer()) setSidebarOpen(false)
    }),
  )

  // An image opened in one conversation does not follow the reader into the next screen.
  createEffect(on(route, closeImagePreviews, { defer: true }))

  // The browser extension and Hex are desktop tools, including for phones with a paired mouse.
  if (!phoneHub) createTipToasts()

  useDeepLinks()

  const [state, setState] = createStore<{
    tabsWidth: number
    tabsMount: HTMLElement | undefined
    tabsAside: HTMLElement | undefined
    tabsPanel: HTMLElement | undefined
  }>({
    tabsWidth: conversationSidebar() ? 278 : 240,
    tabsMount: undefined,
    tabsAside: undefined,
    tabsPanel: undefined,
  })

  const verticalTabs = () => (conversationSidebar() || preferences.appearance.tabLayout() !== "horizontal") && !mobile()

  const organizedSidebar = () =>
    preferences.appearance.tabLayout() === "vertical" && preferences.general.sidebarOrganize() !== "list"

  const toggleSidebar = () => setSidebarOpen(!sidebarOpen())

  // How far closed the docked sidebar is, and how far in its peek has it, undefined while it isn't peeking.
  const sidebar: SidebarPose = {
    closed: sidebarOpen() ? 0 : 1,
    peek: undefined,
  }

  let peekSurface: HTMLDivElement | undefined
  let peekAction: HTMLElement | null | undefined

  // The docked sidebar and its peek are one sidebar, shown as far in as whichever has it further.
  const sidebarHidden = () => (sidebar.peek === undefined ? sidebar.closed : Math.min(sidebar.closed, 1 - sidebar.peek))

  // A peek slides the contents in its own box, where docking slides them by sizing the aside. Reduced motion fades
  // them in place instead.
  const paintSidebarContents = () => {
    const mount = state.tabsMount

    if (!mount) return
    const peeking = sidebar.peek !== undefined
    const hidden = sidebarHidden()
    const fade = peeking && prefersReducedMotion()
    const rtl = document.documentElement.dir === "rtl"
    const shift = peeking && !fade && hidden > 0 ? `translateX(${(rtl ? 100 : -100) * hidden}%)` : ""
    const opacity = fade ? (hidden === 0 ? "" : `${1 - hidden}`) : panelOpacity(hidden)
    mount.style.opacity = opacity
    mount.style.transform = shift

    if (peekSurface) {
      // Lifted while it floats, and settling as a dock lands. It fades with the contents, so its hairline and shadow,
      // which reach past its end edge, leave with them rather than lingering at the window's edge.
      peekSurface.style.opacity = peeking ? `${sidebar.closed * Number(opacity || 1)}` : ""
      peekSurface.style.transform = shift
    }

    // Step the header action past the floating toggle until a dock carries the toggle to the header's end.
    if (peeking && peekAction === undefined)
      peekAction = mount.querySelector<HTMLElement>('[data-slot="sidebar-header"][data-has-action] > :first-child')

    if (peekAction)
      peekAction.style.transform = peeking
        ? `translateX(calc(${(rtl ? -1 : 1) * sidebar.closed} * (${collapsedSidebarToggleEnd}px - var(--sidebar-inset-start))))`
        : ""

    if (!peeking) peekAction = undefined
  }

  const sidebarMotion = createPanelMotion({
    open: sidebarOpen,
    // The aside's real width moves main's edge with the sidebar's; its contents keep their width, pinned to that edge.
    paint: (closed) => {
      sidebar.closed = closed
      const aside = state.tabsAside

      if (aside) aside.style.width = `${width() * (1 - closed)}px`

      // Dims the contents, background included, as they leave and brightens them as they arrive.
      paintSidebarContents()
      paintCollapsedSlots(closed)
    },
    // The contents slide by their own width, which a peek widens past the docked sidebar's.
    measure: () => measureSidebarToggles((state.tabsMount?.offsetWidth ?? width()) * sidebarHidden()),
    // A dock from a peek already shows the sidebar, so reduced motion has nothing to fade in.
    element: () => (peek.handedOff() ? undefined : state.tabsPanel),
    distance: width,
  })

  const peek = createSidebarPeek({
    enabled: verticalTabs,
    available: () => verticalTabs() && !drawer() && !sidebarOpen() && !sidebarMotion.present(),
    open: sidebarOpen,
    aside: () => state.tabsAside,
    panel: () => state.tabsPanel,
    paint: (shown) => {
      sidebar.peek = shown
      paintSidebarContents()
    },
    whenDocked: sidebarMotion.whenSettled,
  })

  guardClosingFocus({
    root: () => state.tabsAside,
    closing: () => !sidebarOpen() && sidebarMotion.present(),
    // The toggle that reopens the sidebar, outside it.
    target: () =>
      [...document.querySelectorAll<HTMLElement>('button[aria-controls="vertical-tabs-sidebar"]')].find(
        (button) => !state.tabsAside?.contains(button),
      ),
  })

  command.register("sidebar", () =>
    verticalTabs()
      ? [
          {
            ...sidebarToggleCommand,
            title: language.t("command.sidebar.toggle"),
            category: language.t("command.category.view"),
            onSelect: toggleSidebar,
          },
        ]
      : [],
  )
  // Every surface has a palette: routes with their own register under the same key, and the newest wins.
  command.register("palette", () => [
    {
      id: "command.palette",
      title: language.t("command.palette"),
      hidden: true,
      onSelect: async () => {
        const { DialogCommandPalette } = await import("@/shell/commands/dialog")
        void dialog.show(() => <DialogCommandPalette />)
      },
    },
  ])
  command.register("commands", () => [
    {
      id: COMMAND_SEARCH_ID,
      title: language.t("command.commands.search"),
      category: language.t("command.category.view"),
      onSelect: async () => {
        const { DialogCommandSearch } = await import("@/shell/commands/command-search")
        void dialog.show(() => <DialogCommandSearch />)
      },
    },
  ])
  const bottomTitlebar = () => mobile() && preferences.general.mobileTitlebarPosition() === "bottom"
  const dragInset = () => windowDragEnabled(platform) && !mobile()

  const captions = () =>
    conversationSidebar() && platform.platform === "desktop" && platform.os === "windows" && !platform.windowFullscreen?.()

  return (
    <ConversationContext.Provider value={conversations}>
      <div
        data-conversations={conversationSidebar() || undefined}
        class="relative bg-v2-background-bg-deep flex-1 min-h-0 min-w-0 flex flex-col select-none [&_input]:select-text [&_textarea]:select-text [&_[contenteditable]]:select-text"
        style={{
          "--bean-captions": captions()
            ? `calc(100vw - env(titlebar-area-width, calc(100vw - ${settingsWindowsControlsBaseWidth}px)))`
            : "0px",
          // Mobile panels only need clearance for their outer border.
          "--shell-inline-inset": mobile() || conversationSidebar() ? "0px" : "8px",
          "--session-header-inset-end": verticalTabs() ? "10px" : "12px",
          "--sidebar-inset-start": conversationSidebar() ? "15px" : "11px",
          "--sidebar-inset-end": conversationSidebar() ? "15px" : "3px",
          "--sidebar-divider-bleed":
            preferences.appearance.tabLayout() === "inbox" || organizedSidebar() ? "var(--shell-inline-inset)" : "0px",
          // A bottom mobile titlebar leaves main's top edge to the safe area. Native Windows chrome supplies the gap;
          // retain outer-outline clearance.
          "--shell-top-inset":
            mobile() || conversationSidebar()
              ? "0px"
              : platform.platform === "desktop" && platform.os === "windows"
                ? "1px"
                : "8px",
          "--shell-bottom-inset":
            mobile() || conversationSidebar()
              ? "0px"
              : "max(0px, calc(8px - var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px))))",
          "background-color": mobile() ? "var(--phone-bg)" : undefined,
        }}
      >
        <Titlebar
          verticalTabs={verticalTabs() ? { mount: state.tabsMount } : undefined}
          conversationSidebar={conversationSidebar()}
        />
        <div class="relative flex flex-1 min-h-0 min-w-0 flex-row">
          {/* The empty inset above the panels moves the window, as the titlebar does. */}
          <Show when={dragInset()}>
            <div
              data-slot="shell-drag-inset"
              aria-hidden="true"
              class="absolute inset-x-0 top-0 h-[var(--shell-top-inset,8px)]"
              data-tauri-drag-region
            />
          </Show>
          <Show when={conversations} keyed>
            {(model) => <ConversationSidebar mount={state.tabsMount} model={model} />}
          </Show>
          <Show when={drawer() && sidebarOpen()}>
            <button
              type="button"
              tabIndex={-1}
              aria-label={language.t("command.sidebar.toggle")}
              class="absolute inset-0 z-10 bg-black/15"
              data-floating-overlay
              onClick={toggleSidebar}
            />
          </Show>
          <Show when={verticalTabs()}>
            <aside
              id="vertical-tabs-sidebar"
              data-slot="vertical-tabs-sidebar"
              data-focus-scope
              data-state={sidebarOpen() ? "open" : "closed"}
              data-peek={peek.shown() ? "" : undefined}
              onKeyDown={(event) => {
                if (drawer() && event.key === "Escape" && !event.defaultPrevented) toggleSidebar()
              }}
              style={{
                position: drawer() ? "absolute" : undefined,
                "--sidebar-peek-width": peek.shown()
                  ? `calc(${width()}px + var(--shell-inline-inset, 8px))`
                  : `${width()}px`,
              }}
              ref={(element) => setState("tabsAside", element)}
              class="relative z-10 h-full min-h-0 shrink-0"
            >
              {/* Skipped rather than display: none or inert, so neither direction restyles the sidebar's contents and
                  a reopen reuses their layout. */}
              <div
                ref={(element) => setState("tabsPanel", element)}
                data-slot="vertical-tabs-panel"
                data-floating-overlay={peek.shown() || drawer() ? "" : undefined}
                class="absolute inset-0 overflow-clip [contain:layout_style_paint] [overflow-clip-margin:var(--sidebar-divider-bleed,0px)]"
                classList={{
                  "z-20": organizedSidebar(),
                  "[content-visibility:hidden]": !sidebarMotion.present() && !peek.shown(),
                }}
              >
                {/* Under a peek's contents, so they dim over the sidebar's own background, as when docking, rather than
                  showing the content beneath through them. */}
                <div
                  ref={peekSurface}
                  data-slot="vertical-tabs-peek-surface"
                  aria-hidden="true"
                  class="pointer-events-none absolute inset-y-0 end-0 bg-v2-background-bg-deep shadow-[var(--v2-elevation-floating)]"
                  style={{ width: "var(--sidebar-peek-width)" }}
                />
                <div
                  ref={(element) => setState("tabsMount", element)}
                  data-slot="vertical-tabs-mount"
                  class="absolute inset-y-0 end-0 contain-strict [overflow-clip-margin:var(--sidebar-divider-bleed,0px)] will-change-[opacity] flex min-h-0 flex-col bg-v2-background-bg-deep ps-[var(--sidebar-inset-start)] pe-[var(--sidebar-inset-end)] pb-[var(--shell-bottom-inset,8px)] pt-[var(--shell-top-inset,8px)]"
                  style={{
                    width: "var(--sidebar-peek-width)",
                    "padding-bottom": "max(12px, var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px)))",
                  }}
                />
              </div>
              {/* Takes the pointer while the sidebar closes, without restyling its contents. */}
              <div class="absolute inset-0 z-20" classList={{ hidden: sidebarOpen() || !sidebarMotion.present() }} />
              <Show when={sidebarOpen() && !drawer()}>
                <Show
                  when={conversations}
                  fallback={
                    <ResizeHandle
                      direction="horizontal"
                      size={width()}
                      min={136}
                      max={maxWidth()}
                      onResize={(width) => setState("tabsWidth", width)}
                      onDraggingChange={setPanelResizing}
                    />
                  }
                >
                  {(model) => (
                    <WorkspaceResizeHandle
                      side="left"
                      direction="horizontal"
                      size={width()}
                      min={240}
                      max={maxWidth()}
                      onResize={(width) => model().workspace.setLeft(width)}
                      reset={() => model().workspace.setLeft(278)}
                      onDraggingChange={setPanelResizing}
                    />
                  )}
                </Show>
              </Show>
            </aside>
          </Show>
          {/* Size containment collapses percentage-height descendants in WebKit. */}
          <main
            inert={drawer() && sidebarOpen() ? true : undefined}
            class="flex-1 min-h-0 min-w-0 overflow-x-hidden flex flex-col items-start contain-content"
            style={{
              "padding-top": bottomTitlebar() ? "env(safe-area-inset-top, 0px)" : "0px",
              // A docked composer touch bar takes over the safe area.
              "padding-bottom":
                bottomTitlebar() || settings.active()
                  ? "0px"
                  : "var(--shell-safe-area-bottom, var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px)))",
              "--settings-bottom-inset": bottomTitlebar()
                ? "40px"
                : "var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px))",
            }}
          >
            <PluginServerCover>
              <Suspense>{props.children}</Suspense>
            </PluginServerCover>
          </main>
          <CollapsedSidebarToggle />
        </div>
        {/* On touch devices the active composer moves its actions here: the bottom edge, or the top of the keyboard.
          Last in order, so it stays below a bottom titlebar (also order-last, but earlier in the DOM). */}
        <div data-slot="composer-touch-bar-mount" class="order-last shrink-0" />
        <PluginSlot at="window.bottom" input={{}} />
        <ToastRegion />
        <UploadToastHost />
      </div>
    </ConversationContext.Provider>
  )
}
