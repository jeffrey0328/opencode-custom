import { Show, createEffect, createMemo, createSignal, onCleanup, untrack } from "solid-js"
import { makeEventListener } from "@solid-primitives/event-listener"
import { createMediaQuery } from "@solid-primitives/media"
import { Badge } from "@opencode/ui/badge"
import { Button } from "@opencode/ui/button"
import { useDialog } from "@opencode/ui/context/dialog"
import { Icon } from "@opencode/ui/icon"
import { IconButton } from "@opencode/ui/icon-button"
import { Keybind } from "@opencode/ui/keybind"
import { Slash } from "@opencode/ui/slash"
import { Tooltip } from "@opencode/ui/tooltip"
import { ComposerEditor } from "./editor/editor"
import { DialogSelectModel, ModelSelectorDrawer } from "@/providers/models/select-dialog"
import { DialogSelectModelUnpaid } from "@/providers/models/unpaid"
import { useIntegrations } from "@/providers/catalog/integrations"
import { providerConnectionName } from "@/settings/providers/accounts"
import { useWorkspaceLocation } from "@/workspaces/location"
import { useProviderNames } from "@/providers/names"
import { useSettings } from "@/settings/model"
import { formatKeybind, useCommand } from "@/shell/commands/command"
import { useLanguage } from "@/runtime/i18n/language"
import { useUsageFormat } from "@/usage/format"
import type { ModelBadge } from "@/usage/limits"
import type { ComposerModel } from "./model"
import type { ComposerModelLabel } from "./model-label"
import {
  createModelChipState,
  selectModelChipPending,
  transitionModelChip,
  type ModelChipEvent,
} from "./model-chip-machine"

export function Composer(props: {
  class?: string
  model: ComposerModel
  borderUnderlay?: boolean
  readOnly?: boolean
  voiceContext?: () => string
  suggestionBoundary?: () => HTMLElement | undefined
}) {
  const dialog = useDialog()
  const command = useCommand()
  const language = useLanguage()
  const mobile = createMediaQuery("(max-width: 767px)")

  const modelName = () => {
    const preview = props.model.model.preview

    if (preview) return preview.model
    const selection = props.model.model.selection
    // The speed shows beside the name, so the name is the model's own.
    const model = selection.standard?.() ?? selection.current()

    if (model) return model.name
    const key = selection.key()

    if (key) return language.t("dialog.model.unavailable", { model: key.modelID })

    return language.t("dialog.model.select.title")
  }

  const modelLabel = () => {
    const preview = props.model.model.preview
    const label = preview ? preview.label : props.model.model.label

    if (label) return label

    return { provider: preview ? preview.provider : props.model.model.providerName, model: modelName() }
  }

  return (
    <div class="flex flex-col gap-3">
      <Show when={mobile() && !props.model.model.loading && !props.model.model.selection.list().length}>
        <p role="status" class="text-[color:var(--phone-warn)]">
          {language.t("model.phone.empty")}
        </p>
      </Show>
      <ComposerEditor
        controller={props.model}
        voiceContext={props.voiceContext}
        borderUnderlay={props.borderUnderlay}
        readOnly={props.readOnly}
        class={props.class}
        modelControlsVisible={!props.model.model.loading || !!props.model.model.preview}
        attachKeybind={command.keybindParts("file.attach")}
        attachShortcut={command.keybind("file.attach")}
        alternateKeybind={[formatKeybind("mod", language.t), "↵"]}
        queueFirstKeybind={[formatKeybind("alt", language.t), "↵"]}
        queueFirstLabel={language.t("session.queue.first")}
        exitShellKeybind={[formatKeybind("esc", language.t)]}
        suggestionBoundary={props.suggestionBoundary}
        modelControl={
          <ComposerModelControl
            loading={props.model.model.loading}
            preview={!!props.model.model.preview}
            paid={props.model.model.paid}
            badge={(props.model.model.preview ?? props.model.model).badge}
            title={language.t("command.model.choose")}
            keybind={command.keybindParts("model.choose")}
            model={props.model.model.selection}
            label={modelLabel()}
            onClose={props.model.restoreFocus}
            onUnpaidClick={() => dialog.show(() => <DialogSelectModelUnpaid model={props.model.model.selection} />)}
          />
        }
      />
    </div>
  )
}

function ComposerModelControl(props: {
  loading: boolean
  preview: boolean
  paid: boolean
  badge?: ModelBadge
  title: string
  keybind: string[]
  model: ComposerModel["model"]["selection"]
  label: ComposerModelLabel
  onClose: () => void
  onUnpaidClick: () => void
}) {
  // A preview paints the chip in its resting state, and the loaded names replace it in place.
  const shouldAnimate = createMemo<boolean>((previous) => previous ?? (props.loading && !props.preview))
  const mobile = createMediaQuery("(max-width: 767px)")
  const dialog = useDialog()
  const language = useLanguage()
  const format = useUsageFormat()
  const location = useWorkspaceLocation()
  const integrations = useIntegrations(() => location().directory)
  const names = useProviderNames()
  const settings = useSettings()
  const command = useCommand()

  const providerName = () => {
    const model = props.model.standard?.() ?? props.model.current()

    return (model && names.alias(model.provider.id)) || props.label.provider
  }

  const connection = () => {
    const model = props.model.standard?.() ?? props.model.current()

    if (!model) return
    const id = model.provider.integrationID ?? model.provider.id
    const integration = integrations.list().find((item) => item.id === id)

    return providerConnectionName(integration, providerName() ?? model.provider.name)
  }

  const badge = () => {
    const value = props.badge

    if (!value) return

    if (value.kind === "free") return { label: language.t("model.tag.free"), danger: false }

    return {
      label: language.t("usage.budget.left", { amount: format.money(value.left, "auto") }),
      danger: value.danger,
    }
  }

  const open = (detail: number) => {
    // The desktop layout's picker is the same for a paid and an unpaid catalog; only the layout without one of its own
    // still needs the unpaid model sheet.
    if (!props.paid && !settings.appearance.conversationSidebar()) return props.onUnpaidClick()
    // A pointer open keeps focus in the composer, so the dialog returns it to the caret. A keyboard open
    // (a click with no pointer presses) returns focus to this trigger instead of moving it to the editor.
    void dialog.show(() => <DialogSelectModel model={props.model} />, detail === 0 ? undefined : props.onClose)
  }

  // A previewed chip is visible before the catalog loads, so a click on it opens the dialog once loading finishes,
  // unless the user moved on first.
  const [chip, setChip] = createSignal(createModelChipState())
  const pending = createMemo(() => selectModelChipPending(chip()))
  let timer: ReturnType<typeof setTimeout> | undefined
  let trigger: HTMLButtonElement | undefined

  const dispatch = (event: ModelChipEvent) => {
    const next = transitionModelChip(chip(), event)
    setChip(next.state)
    next.effects.forEach((effect) => {
      if (effect.type === "open") return open(effect.detail)
      clearTimeout(timer)

      if (effect.type === "timer.start")
        timer = setTimeout(() => dispatch({ type: "timed-out", attempt: effect.attempt }), effect.delayMs)
    })
  }

  createEffect(() => {
    if (!props.loading) untrack(() => dispatch({ type: "loaded", mobile: mobile(), dialogOpen: !!dialog.active }))
  })

  createEffect(() => {
    if (mobile() || dialog.active) untrack(() => dispatch({ type: "cancelled" }))
  })

  // Any other press, key or window switch means the user moved on, so the late catalog must not pop the dialog.
  createEffect(() => {
    if (!pending()) return
    const cancel = () => dispatch({ type: "cancelled" })
    makeEventListener(
      document,
      "pointerdown",
      (event) => {
        if (!(event.target instanceof Node && trigger?.contains(event.target))) cancel()
      },
      { capture: true },
    )
    makeEventListener(document, "keydown", cancel, { capture: true })
    makeEventListener(window, "blur", cancel)
  })

  onCleanup(() => dispatch({ type: "disposed" }))

  const content = () => (
    <>
      <span class="flex min-w-0 flex-1 whitespace-nowrap leading-4">
        <Show when={!mobile() && providerName()}>
          {(name) => (
            <>
              <bdi class="min-w-0 shrink-[2] truncate text-v2-text-text-faint">{name()}</bdi>
              <Slash />
              <span class="sr-only">{" / "}</span>
            </>
          )}
        </Show>
        <bdi class="min-w-0 flex-1 truncate">{props.label.model}</bdi>
        <Show when={!mobile() && connection()}>
          {(name) => (
            <>
              <Slash />
              <bdi class="min-w-0 truncate text-v2-text-text-faint">{name()}</bdi>
            </>
          )}
        </Show>
      </span>
      <Show when={!mobile() && badge()}>
        {(item) => (
          <Badge class="shrink-0" variant={item().danger ? "danger" : "neutral"}>
            {item().label}
          </Badge>
        )}
      </Show>
      <span class="-ml-0.5 -mr-1 flex shrink-0">
        <Icon name={mobile() ? "phone-chevron-up" : "chevron-down"} />
      </span>
    </>
  )

  const speedLabel = () => props.model.speed?.current() ?? language.t("composer.speed.standard")

  const speedFaster = () => {
    const id = props.model.speed?.current()

    return !!id && !!props.model.speed?.list().find((item) => item.id === id)?.faster
  }

  return (
    <Show when={!props.loading || props.preview}>
      <Show when={!props.loading && !props.preview && props.model.speed?.list().length}>
        <Tooltip
          inactive={mobile()}
          placement="top"
          value={
            <>
              {language.t("composer.speed.button", { speed: speedLabel() })}
              <Keybind keys={command.keybindParts("model.speed.cycle")} variant="neutral" />
            </>
          }
        >
          <IconButton
            data-action="composer-speed"
            variant="ghost-muted"
            size="normal"
            aria-label={language.t("composer.speed.button", { speed: speedLabel() })}
            icon={
              <Icon
                name="phone-bolt"
                class={`shrink-0 ${speedFaster() ? "fill-current text-v2-icon-icon-accent" : "text-v2-text-text-muted"}`}
              />
            }
            onMouseDown={(event: MouseEvent) => event.preventDefault()}
            onClick={() => props.model.speed?.cycle()}
          />
        </Tooltip>
      </Show>
      <Tooltip
        inactive={mobile()}
        placement="top"
        value={
          <>
            {props.title}
            <Keybind keys={props.keybind} variant="neutral" />
          </>
        }
      >
        {/* While loading, the drawer would open on a catalog that isn't there yet, so the inert chip stands in. */}
        <Show
          when={mobile() && !props.loading}
          fallback={
            <Button
              ref={trigger}
              data-action="composer-model"
              data-control-type="dialog"
              variant="ghost-muted"
              size="normal"
              class="min-w-0 max-w-[60cqw] justify-start ![font-weight:400]"
              classList={{ "animate-in fade-in": shouldAnimate(), "flex-1 max-w-none": mobile() }}
              style={{ height: "28px" }}
              aria-busy={pending() || undefined}
              onMouseDown={(event: MouseEvent) => event.preventDefault()}
              onClick={(event: MouseEvent) =>
                dispatch({
                  type: "clicked",
                  detail: event.detail,
                  loading: props.loading,
                  mobile: mobile(),
                  dialogOpen: !!dialog.active,
                })
              }
            >
              {content()}
            </Button>
          }
        >
          <ModelSelectorDrawer
            model={props.model}
            trigger={(triggerProps) => (
              <Button
                {...triggerProps}
                variant="ghost-muted"
                size="normal"
                style={{ height: "28px" }}
                class="min-w-0 max-w-[60cqw] justify-start ![font-weight:400]"
                classList={{ "animate-in fade-in": shouldAnimate(), "flex-1 max-w-none": mobile() }}
                data-action="composer-model"
                data-control-type="drawer"
              >
                {content()}
              </Button>
            )}
            onClose={props.onClose}
          />
        </Show>
      </Tooltip>
    </Show>
  )
}
