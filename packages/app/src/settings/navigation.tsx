import { Button } from "@opencode/ui/button"
import { Icon } from "@opencode/ui/icon"
import { IconButton } from "@opencode/ui/icon-button"
import { Menu } from "@opencode/ui/menu"
import { prefersReducedMotion } from "@opencode/ui/motion"
import { Tabs } from "@opencode/ui/tabs"
import { Tooltip } from "@opencode/ui/tooltip"
import { createMediaQuery } from "@solid-primitives/media"
import {
  createEffect,
  ErrorBoundary,
  For,
  on,
  onCleanup,
  Show,
  type ComponentProps,
  type JSX,
  type ParentProps,
} from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { reportOperation } from "@opencode/util/oplog"
import { useServers } from "@/runtime/server/registry"
import { ErrorPage } from "@/shell/errors/error"
import { CollapsedSidebarToggleSpace } from "@/shell/sidebar-toggle"
import { useSettingsSurface } from "./surface"
import { SettingsSearch } from "./search"
import { isStandalonePage } from "./pages"
import { trackTabHeader } from "./tab-header"
import "./search.css"

type SettingsNavItem = {
  value: string
  label: string
  icon: ComponentProps<typeof Icon>["name"]
  disabled?: boolean
  onPrefetch?: () => void
}

export type SettingsNavGroup = {
  label?: string
  action?: JSX.Element
  items: readonly SettingsNavItem[]
}

// The desktop navigation uses the same 24-unit drawings as the conversation sidebar.
const desktopIcons = new Map([
  ["sliders", "M3 6h6m4 0h8M3 12h11m4 0h3M3 18h4m4 0h10M13 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0M18 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0M11 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0"],
  ["appearance", "M12 2a10 10 0 0 0 0 20q3 0 2-3t2-4h2c7 0 4-13-6-13M7 9h.5M12 6.5h.5M17 9h.5M6.5 14h.5"],
  ["notifications", "M5 10a7 7 0 0 1 14 0v3l2 4H3l2-4zM10 20q2 3 4 0"],
  ["keyboard", "M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2M6 9h.1M10 9h.1M14 9h.1M18 9h.1M6 12h.1M10 12h.1M14 12h.1M18 12h.1M8 15h8"],
  ["archive", "M3 4h18v5H3zM5 9v11h14V9M10 13h4"],
  ["providers", "M12 2l2.6 7.4L22 12l-7.4 2.6L12 22l-2.6-7.4L2 12l7.4-2.6z"],
  ["grid-plus", "M3 3h7v7H3zM14 14h7v7h-7zM3 14h7v7H3zM17.5 3v7M14 6.5h7"],
  ["folder", "M2 6q0-2 2-2h5l3 3h8q2 0 2 2v9q0 2-2 2H4q-2 0-2-2z"],
  ["monitor", "M4 4h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V6q0-2 2-2M12 18v3m-4 0h8"],
  ["globe", "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M2 12h20M12 2q-9 10 0 20 9-10 0-20"],
  ["info", "M22 12a10 10 0 1 0-20 0 10 10 0 0 0 20 0M12 11v6m0-10v.5"],
])

// Tabs make a panel with nothing to Tab to a Tab stop of its own, which rings the whole page and does nothing.
export function SettingsPanel(props: ParentProps<{ value: string; class?: string }>) {
  return (
    <Tabs.Content
      value={props.value}
      class={props.class ? `settings-panel ${props.class}` : "settings-panel"}
      data-scrollable
      tabIndex={-1}
    >
      {props.children}
    </Tabs.Content>
  )
}

export function SettingsNavigation(props: {
  value: string
  groups: readonly SettingsNavGroup[]
  backLabel: string
  hideBack?: boolean
  onBack: () => void
  onChange: (value: string) => void
  mobileAction?: JSX.Element
  children: JSX.Element
}) {
  const surface = useSettingsSurface()
  const servers = useServers()
  const language = useLanguage()

  const device = () => {
    const entry = surface.server()

    if (props.value === "servers" || (entry?.connection && servers.current(entry.connection)))
      return language.t("titlebar.mobile.device.local")

    return entry?.name
  }

  const platform = usePlatform()
  const mobile = createMediaQuery("(max-width: 767px)")
  const searchable = () => surface.view().type === "root"
  const standalone = () => surface.desktop() && isStandalonePage(props.value)
  const showBack = () => surface.search.canReturn() || !props.hideBack
  const canPopOut = () => surface.canPopOut() && (!mobile() || platform.platform === "desktop")

  const back = () => {
    if (surface.search.canReturn()) return surface.search.back()
    props.onBack()
  }

  const backLabel = () => (surface.search.canReturn() ? language.t("settings.backToSettings") : props.backLabel)

  const popOutButton = () => (
    <Tooltip placement="bottom" value={language.t("settings.openInNewWindow")}>
      <IconButton
        type="button"
        variant="ghost-muted"
        size="normal"
        data-action="settings-pop-out"
        icon={<Icon name="square-arrow-top-right" />}
        aria-label={language.t("settings.openInNewWindow")}
        onClick={() => {
          reportOperation({ category: "ui", action: "click", data: { target: "settings-pop-out" } })
          void surface.popOut()
        }}
      />
    </Tooltip>
  )

  const current = () => props.groups.flatMap((group) => group.items).find((item) => item.value === props.value)

  const change = (value: string) => {
    const content =
      surface.desktop() && value !== props.value ? root?.querySelector<HTMLElement>(".settings-content") : undefined

    content
      ?.getAnimations()
      .filter((animation) => animation.id === "settings-page-entry")
      .forEach((animation) => animation.cancel())
    surface.search.clear()
    props.onChange(value)

    if (content && !prefersReducedMotion()) {
      content.animate(
        [
          { opacity: 0, transform: "translateY(4px)" },
          { opacity: 1, transform: "translateY(0)" },
        ],
        { duration: 160, easing: "ease-out" },
      ).id = "settings-page-entry"
    }
  }

  let root: HTMLDivElement | undefined

  // In the wide layout every page shares this scroller, so a newly opened page starts at its top. The scroll offset is
  // DOM state, and a page opens from tabs, search, links between pages and history, so this follows the selected page
  // instead of one event handler.
  createEffect(
    on(
      () => props.value,
      () => root?.scrollTo({ top: 0 }),
      { defer: true },
    ),
  )

  // Each page renders its own header, so it is found again once the selected page has mounted.
  createEffect(
    on(
      () => props.value,
      () => {
        let release: (() => void) | undefined

        const frame = requestAnimationFrame(() => {
          const header = root?.querySelector<HTMLElement>(".settings-content .settings-tab-header")

          if (root && header) release = trackTabHeader(root, header)
        })

        onCleanup(() => {
          cancelAnimationFrame(frame)
          release?.()
        })
      },
    ),
  )

  return (
    <Tabs ref={root} orientation="vertical" variant="settings" value={props.value} onChange={change} class="settings">
      <div class="settings-mobile-nav">
        <div class="flex min-w-0 items-center">
          {/* Starts after the shell's 8px inset and this row's 16px padding. Its 32px height makes the row 48px tall,
              like the session header, so the back button centers on the collapsed sidebar toggle's line. */}
          <CollapsedSidebarToggleSpace start={24} class="h-8" />
          <Show when={showBack()}>
            <button type="button" class="settings-back" onClick={back}>
              <Icon name="arrow-left" class="settings-back-icon" />
              <span>{backLabel()}</span>
            </button>
          </Show>
        </div>
        <div class="settings-mobile-actions">
          {props.mobileAction}
          <Show when={canPopOut()}>{popOutButton()}</Show>
          <Menu placement="bottom-end" gutter={8}>
            <Menu.Trigger as={Button} size="normal" variant="outline" class="settings-mobile-menu-trigger">
              <span>{current()?.label}</span>
              <Icon name="chevron-down" />
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Content class="settings-mobile-menu" onEscapeKeyDown={(event) => event.stopPropagation()}>
                <Menu.RadioGroup value={props.value} onChange={change}>
                  <For each={props.groups}>
                    {(group, index) => (
                      <>
                        <Show when={index() > 0}>
                          <Menu.Separator />
                        </Show>
                        <For each={group.items}>
                          {(item) => (
                            <Menu.RadioItem
                              value={item.value}
                              disabled={item.disabled}
                              closeOnSelect
                              onPointerEnter={(event: PointerEvent) => {
                                if (item.disabled || event.pointerType === "touch") return
                                item.onPrefetch?.()
                              }}
                              onFocus={() => !item.disabled && item.onPrefetch?.()}
                            >
                              <Icon name={item.icon} />
                              {item.label}
                            </Menu.RadioItem>
                          )}
                        </For>
                      </>
                    )}
                  </For>
                </Menu.RadioGroup>
              </Menu.Content>
            </Menu.Portal>
          </Menu>
        </div>
      </div>
      <Show when={!standalone()}>
      <aside class="settings-sidebar" data-searchable={searchable()}>
        <div class="settings-nav">
          <Show when={surface.desktop()}>
            <h2 class="bean-settings-heading">{language.t("settings.phone.title")}</h2>
          </Show>
          <Show when={!surface.desktop() && (showBack() || canPopOut())}>
            <div class="settings-nav-header">
              <Show when={showBack()} fallback={<span />}>
                <button type="button" class="settings-back" onClick={back}>
                  <Icon name="arrow-left" class="settings-back-icon" />
                  <span>{backLabel()}</span>
                </button>
              </Show>
              <Show when={canPopOut()}>{popOutButton()}</Show>
            </div>
          </Show>
          <Show when={searchable()}>
            <SettingsSearch />
          </Show>
          <Show when={!searchable() || !surface.search.active()}>
            <Tabs.List class="settings-nav-groups" data-scrollable>
              <For each={props.groups}>
                {(group) => (
                  <div class="settings-nav-group">
                    <Show when={group.label || group.action}>
                      <div class="settings-nav-group-header" data-component="settings-nav-group-header">
                        <span>{group.label}</span>
                        {group.action}
                      </div>
                    </Show>
                    <For each={group.items}>
                      {(item) => (
                        <Tabs.Trigger
                          value={item.value}
                          disabled={item.disabled}
                          onPointerEnter={(event: PointerEvent) => {
                            if (item.disabled || event.pointerType === "touch") return
                            item.onPrefetch?.()
                          }}
                          onFocus={() => !item.disabled && item.onPrefetch?.()}
                        >
                          <Show when={surface.desktop() && desktopIcons.get(item.icon)} fallback={<Icon name={item.icon} />}>
                            {(path) => (
                              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round">
                                <path d={path()} />
                              </svg>
                            )}
                          </Show>
                          {item.label}
                        </Tabs.Trigger>
                      )}
                    </For>
                  </div>
                )}
              </For>
            </Tabs.List>
          </Show>
        </div>
      </aside>
      </Show>
      <div class="settings-content">
        <Show when={surface.desktop()}>
          <div class="bean-settings-header">
            <h2>{current()?.label}</h2>
            <span>{device()}</span>
          </div>
        </Show>
        <ErrorBoundary
          fallback={(error, reset) => {
            // Keep a failed page inside the content area; choosing another page renders it again.
            createEffect(on(() => props.value, reset, { defer: true }))

            return <ErrorPage error={error} />
          }}
        >
          {props.children}
        </ErrorBoundary>
      </div>
    </Tabs>
  )
}
