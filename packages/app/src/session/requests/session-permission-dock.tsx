import { Option, Schema } from "effect"
import { Popover } from "@kobalte/core/popover"
import { createEffect, For, on, onCleanup, Show } from "solid-js"
import { createMediaQuery } from "@solid-primitives/media"
import { createStore } from "solid-js/store"
import type { PermissionRequest } from "@opencode/client/promise"
import { Button } from "@opencode/ui/button"
import { createOverlayFocus } from "@opencode/ui/context/overlay-focus"
import { DockPrompt } from "@opencode/session-ui/dock-prompt"
import { Icon } from "@opencode/ui/icon"
import { IconButton } from "@opencode/ui/icon-button"
import { useLanguage } from "@/runtime/i18n/language"
import type { PermissionDecision } from "./permission-machine"
import "./session-permission-dock.css"

const decodeToolInput = Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.Unknown))

const isString = Schema.is(Schema.String)

const alwaysKeys = {
  read: "session.permission.always.read",
  write: "session.permission.always.write",
  shell: "session.permission.always.shell",
  directory: "session.permission.always.directory",
  web: "session.permission.always.web",
  generic: "session.permission.always.generic",
} as const

const denyKeys = {
  read: "session.permission.deny.read",
  write: "session.permission.deny.write",
  shell: "session.permission.deny.shell",
  directory: "session.permission.deny.directory",
  web: "session.permission.deny.web",
  generic: "session.permission.deny.generic",
} as const

type ActionKind = keyof typeof alwaysKeys

const actionKinds = new Map<string, ActionKind>([
  ["read", "read"],
  ["edit", "write"],
  ["write", "write"],
  ["patch", "write"],
  ["shell", "shell"],
  ["bash", "shell"],
  ["external_directory", "directory"],
  ["webfetch", "web"],
  ["websearch", "web"],
])

const HOVER_CLOSE_DELAY_MS = 160

// The trigger and the popover sit one gutter apart; this widens both hit zones so a slow pointer crossing the gap
// never reads as leaving the pair.
const HOVER_BRIDGE_PX = 16

function PermissionDetailItem(props: {
  text: string
  icon?: boolean
  title: string
  closeLabel: string
  open: boolean
  hovered: boolean
  onOpenChange: (open: boolean) => void
  onHover: (hovered: boolean) => void
}) {
  const overlayFocus = createOverlayFocus()
  let trigger: HTMLButtonElement | undefined
  let content: HTMLElement | undefined
  let closeTimer: ReturnType<typeof setTimeout> | undefined

  const clearCloseTimer = () => {
    if (closeTimer === undefined) return
    clearTimeout(closeTimer)
    closeTimer = undefined
  }

  const nearBridge = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false
    const zones = [trigger?.getBoundingClientRect(), content?.getBoundingClientRect()]

    return zones.some(
      (rect) =>
        rect !== undefined &&
        x >= rect.left - HOVER_BRIDGE_PX &&
        x <= rect.right + HOVER_BRIDGE_PX &&
        y >= rect.top - HOVER_BRIDGE_PX &&
        y <= rect.bottom + HOVER_BRIDGE_PX,
    )
  }

  const scheduleClose = () => {
    if (closeTimer !== undefined) return
    closeTimer = setTimeout(() => {
      closeTimer = undefined
      props.onHover(false)
    }, HOVER_CLOSE_DELAY_MS)
  }

  onCleanup(clearCloseTimer)

  createEffect(() => {
    if (!props.hovered) {
      clearCloseTimer()

      return
    }

    // Follow the pointer across the gap between trigger and popover; only a pointer outside both hit zones closes.
    const move = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return

      if (nearBridge(event.clientX, event.clientY)) {
        clearCloseTimer()

        return
      }

      scheduleClose()
    }

    const leaveWindow = (event: PointerEvent) => {
      if (event.pointerType === "mouse" && event.relatedTarget === null) scheduleClose()
    }

    window.addEventListener("pointermove", move)
    window.addEventListener("pointerout", leaveWindow)
    onCleanup(() => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerout", leaveWindow)
    })
  })

  const pointerEnter = (event: PointerEvent) => {
    if (event.pointerType !== "mouse") return

    clearCloseTimer()

    if (!props.open) overlayFocus.openChanged(true)

    props.onHover(true)
  }

  const pointerMove = (event: PointerEvent) => {
    if (event.pointerType !== "mouse") return

    if (nearBridge(event.clientX, event.clientY)) clearCloseTimer()
  }

  const pointerLeave = (event: PointerEvent) => {
    if (event.pointerType !== "mouse") return

    if (!nearBridge(event.clientX, event.clientY)) scheduleClose()
  }

  const toggle = () => {
    if (props.open && props.hovered) return

    if (!props.open) overlayFocus.openChanged(true)

    props.onOpenChange(!props.open)
  }

  return (
    <Popover
      open={props.open}
      onOpenChange={(open) => {
        overlayFocus.openChanged(open)
        props.onOpenChange(open)
      }}
      anchorRef={() => trigger}
      placement="top"
      gutter={8}
    >
      <button
        ref={trigger}
        type="button"
        data-slot="permission-new-detail-trigger"
        aria-haspopup="dialog"
        aria-expanded={props.open}
        onPointerEnter={pointerEnter}
        onPointerMove={pointerMove}
        onPointerLeave={pointerLeave}
        onClick={toggle}
      >
        <Show when={props.icon}>
          <Icon name="file-document" size="normal" />
        </Show>
        <code data-slot="permission-new-detail-preview">{props.text}</code>
      </button>
      <Popover.Portal>
        <Popover.Content
          ref={(element) => {
            content = element
          }}
          data-slot="permission-new-detail-popover"
          data-floating-overlay=""
          onOpenAutoFocus={(event) => {
            if (props.hovered) event.preventDefault()
          }}
          onPointerEnter={pointerEnter}
          onPointerMove={pointerMove}
          onPointerLeave={pointerLeave}
          onInteractOutside={(event) => {
            const target = event.detail.originalEvent.target

            if (trigger && target instanceof Node && trigger.contains(target)) event.preventDefault()
          }}
          onCloseAutoFocus={(event) => {
            const active = document.activeElement

            // A hover-opened popover never took focus, so closing it leaves focus where the reader had it.
            if (active && active !== document.body && active !== trigger && !content?.contains(active)) {
              event.preventDefault()

              return
            }

            overlayFocus.restore(event, trigger)
          }}
        >
          <div data-slot="permission-new-detail-popover-header">
            <Popover.Title data-slot="permission-new-detail-popover-title">{props.title}</Popover.Title>
            <Popover.CloseButton
              as={IconButton}
              size="small"
              variant="ghost"
              icon={<Icon name="close" />}
              aria-label={props.closeLabel}
            />
          </div>
          <div data-slot="permission-new-detail-full" data-scrollable>
            <code>{props.text}</code>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover>
  )
}

export function SessionPermissionDock(props: {
  request: PermissionRequest
  responding: boolean
  onDecide: (response: PermissionDecision) => void
  newDesktop?: boolean
  active?: boolean
  onActivate?: () => void
  device?: string
  connected?: boolean
}) {
  const language = useLanguage()

  const [store, setStore] = createStore<{
    choice?: PermissionDecision
    collapsed: boolean
    preview?: string
    previewHovered?: string
  }>({
    collapsed: false,
  })

  const active = () => props.active !== false
  const collapsed = () => !active() || store.collapsed

  const setDetailPreview = (key: string, open: boolean) => {
    if (open) {
      setStore("preview", key)

      return
    }

    if (store.preview === key) setStore("preview", undefined)

    if (store.previewHovered === key) setStore("previewHovered", undefined)
  }

  const setDetailHover = (key: string, hovered: boolean) => {
    if (hovered) {
      setStore({ preview: key, previewHovered: key })

      return
    }

    if (store.previewHovered === key) setStore("previewHovered", undefined)

    if (store.preview === key) setStore("preview", undefined)
  }

  const clearDetailPreview = () => setStore({ preview: undefined, previewHovered: undefined })

  createEffect(on(() => props.request.id, clearDetailPreview, { defer: true }))
  createEffect(
    on(
      collapsed,
      (isCollapsed) => {
        if (isCollapsed) clearDetailPreview()
      },
      { defer: true },
    ),
  )

  createEffect(
    on(
      active,
      (isActive, wasActive) => {
        if (isActive && wasActive === false) setStore("collapsed", false)
      },
      { defer: true },
    ),
  )

  const activate = () => {
    setStore("collapsed", false)
    props.onActivate?.()
  }

  const actionKind = (): ActionKind => actionKinds.get(props.request.action) ?? "generic"

  const heading = () => props.request.message || toolDescription() || props.request.action

  const toolDescription = () => {
    const key = `settings.permissions.tool.${props.request.action}.description`
    // SAFETY: an action without a curated description returns the key itself, which the check below detects.
    const value = language.t(key as Parameters<typeof language.t>[0])

    if (value === key) return ""

    return value
  }

  const saveable = () => !!props.request.save?.length

  const choices = () => [
    {
      value: "once" as const,
      label: language.t("ui.permission.allowOnce"),
      description: language.t("session.permission.onceOnly"),
      disabled: false,
    },
    {
      value: "session" as const,
      label: language.t("session.permission.allowInConversation"),
      description: language.t(saveable() ? "session.permission.conversationOnly" : "session.permission.cannotSave"),
      disabled: !saveable(),
    },
    {
      value: "always" as const,
      label: language.t("ui.permission.allowAlways"),
      description: language.t(saveable() ? alwaysKeys[actionKind()] : "session.permission.cannotSave"),
      disabled: !saveable(),
    },
    {
      value: "reject" as const,
      label: language.t("ui.permission.deny"),
      description: language.t(denyKeys[actionKind()]),
      disabled: false,
    },
  ]

  const input = () =>
    Option.match(decodeToolInput(props.request.metadata?.input), {
      onNone: () => [],
      onSome: (value) =>
        Object.entries(value)
          .filter(
            ([key, item]) =>
              !props.newDesktop || key !== "filePath" || !isString(item) || !props.request.resources.includes(item),
          )
          .map(([key, item]) => `${key}: ${isString(item) ? item : JSON.stringify(item)}`),
    })

  const phone = createMediaQuery("(max-width: 767px)")

  // The phone shows the command once: its resource line already carries it, so a matching argument is dropped and the command needs no key name.
  const phoneInput = () =>
    Option.match(decodeToolInput(props.request.metadata?.input), {
      onNone: () => [],
      onSome: (value) =>
        Object.entries(value)
          .filter(([, item]) => !isString(item) || !props.request.resources.includes(item))
          .map(([key, item]) =>
            key === "command" && isString(item) ? item : `${key}: ${isString(item) ? item : JSON.stringify(item)}`,
          ),
    })

  const lines = () => (phone() ? phoneInput() : input())

  return (
    <Show
      when={props.newDesktop}
      fallback={
        <DockPrompt
          kind="permission"
          header={
            <div data-slot="permission-row" data-variant="header">
              <span data-slot="permission-icon">
                <Icon name="warning" size="normal" />
              </span>
              <div data-slot="permission-header-title">{language.t("notification.permission.title")}</div>
            </div>
          }
          footer={
            <>
              <div />
              <div data-slot="permission-footer-actions">
                <Button
                  variant="submit"
                  size="normal"
                  onClick={() => store.choice && props.onDecide(store.choice)}
                  disabled={props.responding || props.connected === false || !store.choice}
                >
                  {language.t("ui.common.confirm")}
                </Button>
              </div>
            </>
          }
        >
          <div data-slot="permission-row">
            <span data-slot="permission-spacer" aria-hidden="true" />
            <Show when={toolDescription()} fallback={<code data-slot="permission-action">{props.request.action}</code>}>
              <div data-slot="permission-hint">{toolDescription()}</div>
            </Show>
          </div>

          <Show when={props.request.message}>
            {(message) => (
              <div data-slot="permission-row">
                <span data-slot="permission-spacer" aria-hidden="true" />
                <div data-slot="permission-hint">{message()}</div>
              </div>
            )}
          </Show>

          <Show when={lines().length > 0}>
            <div data-slot="permission-row">
              <span data-slot="permission-spacer" aria-hidden="true" />
              {/* Scrolls rather than truncates: the user approves these arguments, so all of them must be reachable */}
              <div data-slot="permission-input" data-scrollable>
                <For each={lines()}>{(line) => <code class="text-text-weak break-all">{line}</code>}</For>
              </div>
            </div>
          </Show>

          <Show when={props.request.resources.length > 0}>
            <div data-slot="permission-row">
              <span data-slot="permission-spacer" aria-hidden="true" />
              <div data-slot="permission-patterns">
                <For each={props.request.resources}>
                  {(pattern) => <code class="text-text-base break-all">{pattern}</code>}
                </For>
              </div>
            </div>
          </Show>

          <div data-slot="permission-row">
            <span data-slot="permission-spacer" aria-hidden="true" />
            <div
              data-slot="permission-options"
              role="radiogroup"
              aria-label={language.t("notification.permission.title")}
            >
              <For each={choices()}>
                {(choice) => (
                  <button
                    type="button"
                    data-slot="permission-option"
                    data-picked={store.choice === choice.value}
                    role="radio"
                    aria-checked={store.choice === choice.value}
                    disabled={props.responding || choice.disabled}
                    title={choice.description}
                    onClick={() => setStore("choice", choice.value)}
                  >
                    <span data-slot="permission-option-box" aria-hidden="true">
                      <span data-slot="permission-option-dot" />
                    </span>
                    <span data-slot="permission-option-label">{choice.label}</span>
                  </button>
                )}
              </For>
            </div>
          </div>
        </DockPrompt>
      }
    >
      <DockPrompt
        kind="permission"
        collapsed={collapsed()}
        header={
          <>
            <div data-slot="permission-new-header" onClick={() => collapsed() && activate()}>
              <Icon name="shield" size="normal" />
              <strong>{language.t("notification.permission.title")}</strong>
              <span>{props.device}</span>
              <button
                type="button"
                aria-expanded={!collapsed()}
                aria-label={language.t(collapsed() ? "session.permission.restore" : "session.permission.minimize")}
                onClick={(event) => {
                  event.stopPropagation()

                  if (!active()) return activate()

                  setStore("collapsed", (value) => !value)
                }}
              >
                <Icon name={collapsed() ? "chevron-up" : "chevron-down"} size="small" />
              </button>
            </div>
            <Show when={collapsed()}>
              <div data-slot="permission-new-collapsed-title" onClick={activate}>
                {heading()}
              </div>
            </Show>
          </>
        }
        footer={
          <Show when={!collapsed()}>
            <span>{language.t("session.permission.choose")}</span>
            <Button
              variant="submit"
              size="normal"
              disabled={props.responding || !props.connected || !store.choice}
              onClick={() => store.choice && props.onDecide(store.choice)}
            >
              {language.t("ui.common.confirm")}
            </Button>
          </Show>
        }
      >
        <Show when={!collapsed()}>
          <div data-slot="permission-new-content" data-scrollable>
            <strong data-slot="permission-new-title">{heading()}</strong>
            <div
              data-slot="permission-new-detail"
              data-scrollable
              aria-label={language.t("session.permission.resources")}
            >
              <Show when={!props.request.resources.length}>
                <PermissionDetailItem
                  text={props.request.action}
                  icon
                  title={language.t("session.permission.action")}
                  closeLabel={language.t("ui.common.close")}
                  open={store.preview === "action"}
                  hovered={store.previewHovered === "action"}
                  onOpenChange={(open) => setDetailPreview("action", open)}
                  onHover={(hovered) => setDetailHover("action", hovered)}
                />
              </Show>
              <For each={props.request.resources}>
                {(resource, index) => {
                  const key = () => `resource:${index()}`

                  return (
                    <PermissionDetailItem
                      text={resource}
                      icon
                      title={language.t("session.permission.resources")}
                      closeLabel={language.t("ui.common.close")}
                      open={store.preview === key()}
                      hovered={store.previewHovered === key()}
                      onOpenChange={(open) => setDetailPreview(key(), open)}
                      onHover={(hovered) => setDetailHover(key(), hovered)}
                    />
                  )
                }}
              </For>
              <For each={input()}>
                {(line, index) => {
                  const key = () => `input:${index()}`

                  return (
                    <PermissionDetailItem
                      text={line}
                      title={language.t("session.permission.action")}
                      closeLabel={language.t("ui.common.close")}
                      open={store.preview === key()}
                      hovered={store.previewHovered === key()}
                      onOpenChange={(open) => setDetailPreview(key(), open)}
                      onHover={(hovered) => setDetailHover(key(), hovered)}
                    />
                  )
                }}
              </For>
            </div>
            <div
              data-slot="permission-new-options"
              role="radiogroup"
              aria-label={language.t("notification.permission.title")}
            >
              <For each={choices()}>
                {(choice) => (
                  <div data-slot="permission-new-choice">
                    <button
                      type="button"
                      role="radio"
                      aria-checked={store.choice === choice.value}
                      aria-describedby={`${props.request.id}-${choice.value}-description`}
                      disabled={props.responding || choice.disabled}
                      onClick={() => setStore("choice", choice.value)}
                    >
                      <span data-slot="permission-new-radio" data-picked={store.choice === choice.value} />
                      {choice.label}
                    </button>
                    <span
                      data-slot="permission-new-scope"
                      id={`${props.request.id}-${choice.value}-description`}
                    >
                      {choice.description}
                    </span>
                  </div>
                )}
              </For>
            </div>
            <Show when={saveable()}>
              <div data-slot="permission-new-save" aria-label={language.t("session.permission.scope")}>
                <For each={props.request.save}>{(scope) => <code>{scope}</code>}</For>
              </div>
            </Show>
          </div>
        </Show>
      </DockPrompt>
    </Show>
  )
}
