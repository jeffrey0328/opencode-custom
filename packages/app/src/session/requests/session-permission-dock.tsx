import { Option, Schema } from "effect"
import { createEffect, For, on, Show } from "solid-js"
import { createStore } from "solid-js/store"
import type { PermissionRequest } from "@opencode/client/promise"
import { Button } from "@opencode/ui/button"
import { DockPrompt } from "@opencode/session-ui/dock-prompt"
import { Icon } from "@opencode/ui/icon"
import { useLanguage } from "@/runtime/i18n/language"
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

export function SessionPermissionDock(props: {
  request: PermissionRequest
  responding: boolean
  onDecide: (response: "once" | "always" | "reject") => void
  newDesktop?: boolean
  active?: boolean
  onActivate?: () => void
  device?: string
  connected?: boolean
}) {
  const language = useLanguage()

  const [store, setStore] = createStore<{ choice?: "once" | "always" | "reject"; collapsed: boolean }>({
    collapsed: false,
  })
  const active = () => props.active !== false
  const collapsed = () => !active() || store.collapsed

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

  const actionKind = (): ActionKind => {
    if (props.request.action === "read") return "read"
    if (["edit", "write", "patch"].includes(props.request.action)) return "write"
    if (["shell", "bash"].includes(props.request.action)) return "shell"
    if (props.request.action === "external_directory") return "directory"
    if (["webfetch", "websearch"].includes(props.request.action)) return "web"
    return "generic"
  }

  const heading = () => props.request.message || toolDescription() || props.request.action

  const toolDescription = () => {
    const key = `settings.permissions.tool.${props.request.action}.description`
    // SAFETY: an action without a curated description returns the key itself, which the check below detects.
    const value = language.t(key as Parameters<typeof language.t>[0])

    if (value === key) return ""

    return value
  }

  const choices = () => [
    {
      value: "once" as const,
      label: language.t("ui.permission.allowOnce"),
      description: language.t("session.permission.onceOnly"),
    },
    ...(props.request.save?.length
      ? [
          {
            value: "always" as const,
            label: language.t("ui.permission.allowAlways"),
            description: language.t(alwaysKeys[actionKind()]),
          },
        ]
      : []),
    {
      value: "reject" as const,
      label: language.t("ui.permission.deny"),
      description: language.t(denyKeys[actionKind()]),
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

          <Show when={input().length > 0}>
            <div data-slot="permission-row">
              <span data-slot="permission-spacer" aria-hidden="true" />
              {/* Scrolls rather than truncates: the user approves these arguments, so all of them must be reachable */}
              <div data-slot="permission-input" data-scrollable>
                <For each={input()}>{(line) => <code class="text-text-weak break-all">{line}</code>}</For>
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
                    disabled={props.responding}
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
            <div data-slot="permission-new-detail" aria-label={language.t("session.permission.resources")}>
              <Show when={!props.request.resources.length}>
                <div>
                  <Icon name="file-document" size="normal" />
                  <code>{props.request.action}</code>
                </div>
              </Show>
              <For each={props.request.resources}>
                {(resource) => (
                  <div>
                    <Icon name="file-document" size="normal" />
                    <code>{resource}</code>
                  </div>
                )}
              </For>
              <For each={input()}>{(line) => <code>{line}</code>}</For>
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
                      disabled={props.responding}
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
            <Show when={props.request.save?.length}>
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
