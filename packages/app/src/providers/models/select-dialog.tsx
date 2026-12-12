import { Popover } from "@kobalte/core/popover"
import {
  batch,
  Component,
  ComponentProps,
  createEffect,
  createMemo,
  createSelector,
  createSignal,
  For,
  JSX,
  Match,
  Show,
  Suspense,
  Switch,
  lazy,
  on,
  onCleanup,
  onMount,
  untrack,
} from "solid-js"
import { createStore } from "solid-js/store"
import { useLocal, type ModelSelection } from "@/providers/models/selection"
import { isFreeModel } from "@/providers/models/models"
import { useDialog } from "@opencode/ui/context/dialog"
import { popularProviders } from "@/providers/catalog/providers"
import { Button } from "@opencode/ui/button"
import { Badge } from "@opencode/ui/badge"
import { Dialog, DialogBody, DialogTitle } from "@opencode/ui/dialog"
import { Icon } from "@opencode/ui/icon"
import { IconButton } from "@opencode/ui/icon-button"
import { Keybind } from "@opencode/ui/keybind"
import { MenuScroll } from "@opencode/ui/menu-scroll"
import { SearchHighlight, SearchList, type SearchListHandle, type SearchListRow } from "@opencode/ui/search-list"
import { Tooltip } from "@opencode/ui/tooltip"
import { TextInput } from "@opencode/ui/text-input"
import { ModelTooltip } from "./tooltip"
import { ModelDetails } from "./details"
import { useLanguage } from "@/runtime/i18n/language"
import { ExternalLink } from "@/runtime/platform/external-link"
import { useData } from "@/runtime/server/current"
import { useWorkspaceLocation } from "@/workspaces/location"
import { createModelUsage, ModelUsageTag } from "@/usage/model"
import { DialogUsage } from "@/usage/dialog"
import {
  createDialogFlyoutState,
  createModelDrawerState,
  createModelPickerState,
  placeFlyout,
  selectDrawerLoaded,
  selectDrawerOpen,
  selectDrawerRestoreTrigger,
  selectFlyoutFollowsPointer,
  selectFlyoutMenu,
  selectFlyoutMenuKeys,
  selectFlyoutOpenId,
  selectFlyoutPosition,
  selectPickerCanEnterFlyout,
  selectPickerQuery,
  selectPickerView,
  transitionDialogFlyout,
  transitionModelDrawer,
  transitionModelPicker,
  type DialogFlyoutEffect,
  type DialogFlyoutEvent,
  type FlyoutRect,
  type ModelDrawerEvent,
  type ModelPickerEvent,
  type ModelPickerState,
} from "./select-dialog-machine"
import { formatKeybindParts } from "@/shell/commands/command"
import { createEventListener } from "@solid-primitives/event-listener"
import { createResizeObserver } from "@solid-primitives/resize-observer"
import { matchesModelSearch } from "./search"
import { SettingsList } from "@/settings/list"
import {
  CONSOLE_GROUP_KEY,
  consoleModelGroup,
  ProviderModelIcon,
  ProviderModelSections,
} from "@/providers/models/provider-group"
import { consoleProviderName } from "@/providers/catalog/console"
import { useIntegrations } from "@/providers/catalog/integrations"
import { CONSOLE_INTEGRATION } from "@/providers/connect/dialog-machine"
import { providerAccounts } from "@/settings/providers/accounts"
import { useProviderAccountActions } from "@/settings/providers/account-actions"
import { signInAccounts, splitFreeModels, type PickerSection } from "./picker-sections"
import { WorkspaceHeader } from "./picker-header"
import { defaultThinkingVariant, thinkingMenu } from "./thinking-menu"
import "@/settings/settings.css"
import "@/shell/commands/dialog.css"
import "./select-dialog.css"

const MobilePanelDrawer = lazy(async () => {
  const { MobilePanelDrawer } = await import("@/shell/mobile-panel-drawer")

  return { default: MobilePanelDrawer }
})

type ModelState = ModelSelection

type ModelItem = ReturnType<ModelState["list"]>[number]

const modelKey = (model: ModelItem) => `${model.provider.id}:${model.id}`

const providerRank = (id: string) => {
  const rank = popularProviders.indexOf(id)

  return rank < 0 ? popularProviders.length : rank
}

const sortModelGroups = (a: { category: string; items: ModelItem[] }, b: { category: string; items: ModelItem[] }) => {
  const aIndex = popularProviders.indexOf(a.category)
  const bIndex = popularProviders.indexOf(b.category)
  const aPopular = aIndex >= 0
  const bPopular = bIndex >= 0

  if (aPopular && !bPopular) return -1

  if (!aPopular && bPopular) return 1

  if (aPopular && bPopular) return aIndex - bIndex

  return a.items[0].provider.name.localeCompare(b.items[0].provider.name)
}

const ModelList: Component<{
  mobile?: boolean
  open?: boolean
  provider?: string
  onSelect: () => void
  model?: ModelState
}> = (props) => {
  const language = useLanguage()
  const usage = createModelUsage({ refresh: true })

  const controller = createModelSelectorController({
    model: props.model,
    provider: () => props.provider,
    onSelect: props.onSelect,
  })

  const [store, setStore] = createStore<{
    search: string
    active: string
    collapsed: Record<string, boolean>
  }>({
    search: "",
    active: "",
    collapsed: {},
  })

  const models = createMemo(() => controller.models(store.search))
  const modelGroups = createMemo(() => controller.groups(models()))
  const managed = createMemo(() => consoleModelGroup(controller.all()))
  const expanded = (provider: string) => store.search.length > 0 || !store.collapsed[provider]
  const managedIDs = createMemo(() => new Set(managed()?.providers.map((provider) => provider.id) ?? []))

  // Rows in display order: ProviderModelSections nests every managed provider at the first one's position and lists
  // the free models last.
  const visibleModels = () => {
    const split = splitFreeModels(modelGroups())
    const first = split.groups.findIndex((group) => managedIDs().has(group.category))

    return [
      ...split.groups.flatMap((group, index) => {
        if (!managedIDs().has(group.category)) return expanded(group.category) ? group.items : []

        if (index !== first || !expanded(CONSOLE_GROUP_KEY)) return []

        return split.groups
          .filter((item) => managedIDs().has(item.category) && expanded(item.category))
          .flatMap((item) => item.items)
      }),
      ...(split.free && expanded(split.free.category) ? split.free.items : []),
    ]
  }

  let scrollRef: HTMLDivElement | undefined

  const setSearch = (value: string) => {
    setStore("search", value)
    const first = visibleModels()[0]
    setStore("active", first ? modelKey(first) : "")
  }

  createEffect(
    on(
      () => props.open,
      (open) => {
        if (!open) return
        setSearch("")
        scrollRef?.scrollTo(0, 0)
      },
    ),
  )

  const moveActive = (delta: number) => {
    const keys = visibleModels().map(modelKey)

    if (keys.length === 0) return
    const index = keys.indexOf(store.active)
    const start = index === -1 ? (delta > 0 ? -1 : 0) : index
    setStore("active", keys[(start + delta + keys.length) % keys.length])
    queueMicrotask(() => {
      scrollRef
        ?.querySelector<HTMLElement>(`[data-option-key="${CSS.escape(store.active)}"]`)
        ?.scrollIntoView({ block: "nearest" })
    })
  }

  const selectActive = () => {
    const item = visibleModels().find((item) => modelKey(item) === store.active)

    if (item) controller.select(item)
  }

  function ModelRows(props: { items: ModelItem[]; mobile?: boolean }) {
    return (
      <SettingsList variant="catalog">
        <For each={props.items}>
          {(item) => (
            <button
              type="button"
              data-component="settings-row"
              data-option-key={modelKey(item)}
              aria-pressed={controller.current() === modelKey(item)}
              class="-mx-4 w-[calc(100%+32px)] px-4 text-start first:rounded-t-lg last:rounded-b-lg hover:bg-v2-overlay-simple-overlay-hover focus-visible:-outline-offset-2"
              classList={{ "bg-v2-overlay-simple-overlay-hover": store.active === modelKey(item) }}
              onMouseEnter={() => setStore("active", modelKey(item))}
              onMouseLeave={() => setStore("active", "")}
              onClick={() => controller.select(item)}
            >
              <div data-slot="settings-row-copy">
                <div data-slot="settings-row-title" class="flex items-center gap-2">
                  <Tooltip
                    inactive={props.mobile}
                    placement="right-start"
                    gutter={12}
                    openDelay={0}
                    value={<ModelTooltip model={item} latest={item.latest} free={isFreeModel(item)} v2 />}
                  >
                    <span class="min-w-0 truncate">{item.name}</span>
                  </Tooltip>
                  <Show when={isFreeModel(item)}>
                    <Badge class="shrink-0">{language.t("model.tag.free")}</Badge>
                  </Show>
                  <Show when={item.latest}>
                    <Badge class="shrink-0">{language.t("model.tag.latest")}</Badge>
                  </Show>
                  <Show when={usage(item)}>{(value) => <ModelUsageTag usage={value()} />}</Show>
                </div>
              </div>
              <div data-slot="settings-row-control" class="size-4">
                <Show when={controller.current() === modelKey(item)}>
                  <Icon name="check" class="shrink-0 text-v2-icon-icon-base" />
                </Show>
              </div>
            </button>
          )}
        </For>
      </SettingsList>
    )
  }

  return (
    <div class="flex min-h-0 flex-1 flex-col">
      <div data-slot="model-selector-search" class="shrink-0 pt-px pb-3" classList={{ "px-4": !props.mobile }}>
        <TextInput
          type="search"
          appearance="base"
          class="!w-full self-stretch"
          placeholder={language.t("dialog.model.search.placeholder")}
          value={store.search}
          autofocus={!props.mobile}
          spellcheck={false}
          autocorrect="off"
          autocomplete="off"
          autocapitalize="off"
          onInput={(event) => setSearch(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.altKey || event.metaKey) return

            if (event.key === "ArrowDown") {
              event.preventDefault()
              moveActive(1)

              return
            }

            if (event.key === "ArrowUp") {
              event.preventDefault()
              moveActive(-1)

              return
            }

            if (event.key === "Enter" && !event.isComposing) {
              event.preventDefault()
              selectActive()
            }
          }}
          aria-label={language.t("dialog.model.search.placeholder")}
          showClearButton={!!store.search}
          clearIcon="close"
          clearLabel={language.t("common.clear")}
          onClearClick={() => setSearch("")}
        />
      </div>
      <div class="relative min-h-0" classList={{ "flex-1": !props.mobile }}>
        <div
          ref={(element) => (scrollRef = element)}
          class="settings-panel settings-models pt-1 pb-4"
          classList={{ "h-full px-4": !props.mobile, "max-h-[min(360px,40dvh)]": props.mobile }}
        >
          <Show
            when={models().length > 0}
            fallback={<div class="settings-models-status">{language.t("dialog.model.empty")}</div>}
          >
            <Show
              when={props.mobile && store.search.trim()}
              fallback={
                <ProviderModelSections
                  groups={modelGroups()}
                  managed={managed()}
                  expanded={expanded}
                  disabled={store.search.length > 0}
                  onExpandedChange={(key, value) => setStore("collapsed", key, !value)}
                  rows={(items) => <ModelRows items={items} mobile={props.mobile} />}
                />
              }
            >
              <ModelRows items={models()} mobile />
            </Show>
          </Show>
        </div>
      </div>
    </div>
  )
}

type ModelSelectorTriggerProps = Omit<ComponentProps<typeof Popover.Trigger>, "as" | "ref">

type ModelSelectorTrigger = (props: ModelSelectorTriggerProps) => JSX.Element

// Phones pick models from a drawer; wider screens use DialogSelectModel.
export function ModelSelectorDrawer(props: {
  provider?: string
  model?: ModelState
  trigger: ModelSelectorTrigger
  onClose?: () => void
}) {
  const dialog = useDialog()
  const location = useWorkspaceLocation()

  const controller = createModelSelectorController({
    model: props.model,
    provider: () => props.provider,
    onSelect: () => props.onClose?.(),
  })

  const chatgptPlan = createChatgptPlan(controller.current)

  const manage = async () => {
    const { DialogManageModels } = await import("./manage")
    void dialog.show(() => <DialogManageModels />)
  }

  const connect = async () => {
    const { DialogConnectProvider } = await import("@/providers/connect/dialog")
    void dialog.show(() => <DialogConnectProvider directory={location().directory} selection={props.model} />)
  }

  return (
    <ModelDrawer
      trigger={props.trigger}
      onManage={manage}
      model={props.model}
      provider={props.provider}
      onConnect={connect}
      chatgptPlan={chatgptPlan()}
      onClose={() => props.onClose?.()}
    />
  )
}

function ModelDrawer(props: {
  trigger: ModelSelectorTrigger
  model?: ModelState
  provider?: string
  chatgptPlan?: boolean
  onClose: () => void
  onManage: () => void
  onConnect?: () => void
}) {
  const language = useLanguage()
  const [drawer, setDrawer] = createSignal(createModelDrawerState())

  const [providerStage, setProviderStage] = createSignal<{ type: "provider" } | { type: "models"; id: string }>({
    type: "provider",
  })

  let closeTimer: ReturnType<typeof setTimeout> | undefined
  const selection = props.model ?? useLocal().model

  const activeProvider = () => {
    const stage = providerStage()

    if (stage.type !== "models") return

    return stage.id
  }

  const picker = createModelSelectorController({
    model: selection,
    provider: activeProvider,
    onSelect: () => undefined,
  })

  const providers = () =>
    picker.groups(picker.models("")).map((group) => ({
      id: group.category,
      label: group.items[0]?.provider.name ?? group.category,
    }))

  const selectedModel = () => selection.current()
  const variants = () => Object.keys(selectedModel()?.variants ?? {}).filter((item) => item !== "none")
  const thinking = () => selection.variant.current()
  const nativeThinkingToggle = () => Object.hasOwn(selectedModel()?.variants ?? {}, "none")
  const enabled = () => (nativeThinkingToggle() ? thinking() !== "none" : thinking() !== undefined)

  const toggleThinking = () => {
    const next = enabled() ? undefined : defaultThinkingVariant(variants())

    selection.variant.set(nativeThinkingToggle() && next === undefined ? "none" : next)
  }

  const dispatch = (event: ModelDrawerEvent) => {
    const next = transitionModelDrawer(untrack(drawer), event)
    setDrawer(next.state)
    next.effects.forEach((effect) => {
      if (effect.type === "schedule-close-timeout") {
        clearTimeout(closeTimer)
        closeTimer = setTimeout(() => dispatch({ type: "close.timed-out", attempt: effect.attempt }), effect.delayMs)

        return
      }

      if (effect.type === "cancel-close-timeout") return clearTimeout(closeTimer)

      if (effect.action === "manage") return props.onManage()

      if (effect.action === "connect") return props.onConnect?.()

      if (effect.action === "select") setProviderStage({ type: "provider" })
      queueMicrotask(props.onClose)
    })
  }

  onCleanup(() => {
    clearTimeout(closeTimer)
    dispatch({ type: "disposed" })
  })

  let trigger: HTMLDivElement | undefined
  let content: HTMLDivElement | undefined

  return (
    <>
      <div ref={trigger} class="min-w-0">
        {props.trigger({
          "aria-haspopup": "dialog",
          get "aria-expanded"() {
            return selectDrawerOpen(drawer())
          },
          onClick: () => {
            setProviderStage({ type: "provider" })
            dispatch({ type: "opened" })
          },
        })}
      </div>
      <Show when={selectDrawerLoaded(drawer())}>
        <Suspense>
          <MobilePanelDrawer
            hideHeader
            title={language.t("dialog.model.select.title")}
            open={selectDrawerOpen(drawer())}
            onOpenChange={(open) => dispatch({ type: open ? "opened" : "dismissed" })}
            initialFocus={() => content}
            returnFocus={() => trigger?.querySelector("button") ?? undefined}
            onFinalFocus={(event) => {
              if (!selectDrawerRestoreTrigger(drawer())) event.preventDefault()
            }}
            onContentPresentChange={(present) => {
              if (!present) dispatch({ type: "hidden" })
            }}
          >
            <div
              ref={content}
              tabIndex={-1}
              data-slot="model-selector-drawer"
              class="flex min-h-0 flex-col gap-2 outline-none"
            >
              <Show
                keyed
                when={activeProvider()}
                fallback={
                  <div class="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto">
                    <For each={providers()}>
                      {(item) => (
                        <Button
                          variant="ghost"
                          class="min-h-11 w-full !justify-start"
                          onClick={() => setProviderStage({ type: "models", id: item.id })}
                        >
                          {item.label}
                        </Button>
                      )}
                    </For>
                  </div>
                }
              >
                {(providerID) => (
                  <div class="flex min-h-0 flex-1 flex-col">
                    <Button
                      variant="ghost"
                      class="mb-1 min-h-10 w-full !justify-start"
                      onClick={() => setProviderStage({ type: "provider" })}
                    >
                      <Icon name="chevron-left" />
                      {providers().find((item) => item.id === providerID)?.label}
                    </Button>
                    <ModelList
                      mobile
                      open={selectDrawerOpen(drawer())}
                      model={props.model}
                      provider={providerID}
                      onSelect={() => dispatch({ type: "action.selected", action: "select" })}
                    />
                    <Show
                      when={
                        selectedModel() &&
                        selection.current()?.provider.id === providerID &&
                        Object.keys(selectedModel()?.variants ?? {}).length
                      }
                    >
                      <div data-slot="model-thinking-controls" class="flex flex-col gap-2 border-t border-v2-border-border-muted pt-2">
                        <Show when={nativeThinkingToggle()}>
                          <Button
                            variant="ghost"
                            class="min-h-10 w-full !justify-start"
                            role="switch"
                            aria-checked={enabled()}
                            onClick={toggleThinking}
                          >
                            {language.t("model.thinking.label")}:{" "}
                            {language.t(enabled() ? "model.thinking.on" : "model.thinking.off")}
                          </Button>
                        </Show>
                        <Show when={!nativeThinkingToggle()}>
                          <Button
                            variant="ghost"
                            class="min-h-10 w-full !justify-start"
                            role="switch"
                            aria-checked={enabled()}
                            onClick={toggleThinking}
                          >
                            {language.t("model.thinking.custom")}:{" "}
                            {language.t(enabled() ? "model.thinking.on" : "model.thinking.off")}
                          </Button>
                        </Show>
                        <Show when={enabled()}>
                          <div class="flex flex-wrap gap-1">
                            <For each={variants()}>
                              {(variant) => (
                                <Button
                                  variant={thinking() === variant ? "neutral" : "ghost"}
                                  class="min-h-10"
                                  aria-pressed={thinking() === variant}
                                  onClick={() => selection.variant.set(variant)}
                                >
                                  {variant}
                                </Button>
                              )}
                            </For>
                          </div>
                        </Show>
                      </div>
                    </Show>
                  </div>
                )}
              </Show>
              <div data-slot="model-selector-actions" class="flex flex-col gap-2">
                <Button
                  variant="ghost"
                  class="w-full !h-10 !justify-start"
                  icon="sliders"
                  onClick={() => dispatch({ type: "action.selected", action: "manage" })}
                >
                  {language.t("dialog.model.manage")}
                </Button>
                <Show when={props.onConnect}>
                  <Button
                    variant="ghost"
                    class="w-full !h-10 !justify-start"
                    icon="plus"
                    onClick={() => dispatch({ type: "action.selected", action: "connect" })}
                  >
                    {language.t("command.provider.connect")}
                  </Button>
                </Show>
                <Show when={props.chatgptPlan}>
                  <div class="flex min-h-10 items-center gap-2 border-t border-v2-border-border-muted px-3 py-2 text-[13px] leading-5 text-v2-text-text-base">
                    <ProviderModelIcon provider={{ id: "openai", name: "OpenAI" }} class="shrink-0" />
                    <span class="min-w-0 flex-1 truncate">{language.t("dialog.model.chatgptPlan")}</span>
                    <ExternalLink
                      href="https://chatgpt.com/settings/usage"
                      class="flex shrink-0 items-center gap-1 rounded-sm text-v2-text-text-muted no-underline hover:text-v2-text-text-base focus-visible:outline focus-visible:outline-2"
                    >
                      {language.t("dialog.model.chatgptManageUsage")}
                      <Icon name="arrow-up-right" size="small" />
                    </ExternalLink>
                  </div>
                </Show>
              </div>
            </div>
          </MobilePanelDrawer>
        </Suspense>
      </Show>
    </>
  )
}

function createModelSelectorController(input: {
  provider: () => string | undefined
  model?: ModelState
  onSelect: () => void
}) {
  const model = input.model ?? useLocal().model
  const visible = (item: ModelItem) => model.visible({ modelID: item.id, providerID: item.provider.id })
  const inProvider = (item: ModelItem) => !input.provider() || item.provider.id === input.provider()
  const current = () => model.standard?.() ?? model.current()

  const allModels = createMemo(() =>
    model
      .list()
      .filter((item) => visible(item) && inProvider(item))
      .toSorted((a, b) => a.name.localeCompare(b.name)),
  )

  return {
    all: () => model.list().filter(inProvider),
    models: (search: string) => {
      const query = search.trim()

      if (!query) return allModels()

      return allModels().filter((item) => matchesModelSearch(query, [item.name, item.id, item.provider.name]))
    },
    groups: (models: ModelItem[]) =>
      [...Map.groupBy(models, (item) => item.provider.id)]
        .map(([category, items]) => ({ category, items }))
        .sort(sortModelGroups),
    currentProvider: () => current()?.provider.id,
    current: () => {
      const value = current()

      return value ? modelKey(value) : undefined
    },
    select: (item: ModelItem, variant?: string | null) => {
      // Close the picker before updating recent/visibility so the closing list does not reconcile and re-measure.
      input.onSelect()
      batch(() => {
        model.set({ modelID: item.id, providerID: item.provider.id }, { recent: true })

        if (variant !== undefined) model.variant.set(variant ?? undefined)
      })
    },
    setVariant: (item: ModelItem, variant: string) => {
      batch(() => {
        if (current() !== item) model.set({ modelID: item.id, providerID: item.provider.id }, { recent: true })
        model.variant.set(variant)
      })
    },
    variant: (item: ModelItem) => model.variant.current({ providerID: item.provider.id, modelID: item.id }),
  }
}

function createProviderLabels(all: () => ModelItem[]) {
  const managed = createMemo(() => consoleModelGroup(all()))
  const managedIDs = createMemo(() => new Set(managed()?.providers.map((provider) => provider.id)))
  const canonical = (provider: ModelItem["provider"]) => provider.canonical ?? provider.id.replace(/^console-/, "")

  const direct = createMemo(
    () =>
      new Set(
        all()
          .filter((item) => !managedIDs().has(item.provider.id))
          .map((item) => canonical(item.provider)),
      ),
  )

  return {
    group: managed,
    groupIDs: managedIDs,
    name: (provider: ModelItem["provider"]) => {
      const group = managed()

      return group && managedIDs().has(provider.id) ? consoleProviderName(group, provider.name) : provider.name
    },
    // The workspace badge only disambiguates a managed provider that is also connected directly.
    workspace: (provider: ModelItem["provider"]) => {
      const group = managed()

      if (!group || !managedIDs().has(provider.id) || !direct().has(canonical(provider))) return

      return group.workspace
    },
  }
}

const clamp = (value: number) => Math.max(0, Math.min(1, value))

const round = (value: number) => Math.round(value * 1000) / 1000

type ModelRow = {
  type: "model"
  id: string
  item: ModelItem
  section: string
  list: PickerSection<ModelItem>["list"]
  workspace: PickerSection<ModelItem>["workspace"]
}

type ProviderRow = {
  type: "provider"
  id: string
  provider: ComponentProps<typeof ProviderModelIcon>["provider"]
  name: string
  workspace?: string
  count: number
  providerIDs: readonly string[]
}

type PickerRow = ModelRow | ProviderRow

function createChatgptPlan(current: () => string | undefined) {
  const data = useData()
  const location = useWorkspaceLocation()

  return () => {
    if (!current()?.startsWith("openai:")) return false

    const connection = data.location.integration
      .list(location().ref)
      ?.find((integration) => integration.id === "openai")?.connections[0]

    return connection?.type === "credential" && connection.method === "oauth"
  }
}

function ChatgptPlanFooter() {
  const language = useLanguage()

  return (
    <>
      <div class="h-px bg-v2-border-border-muted" />
      <div class="flex min-h-10 items-center gap-2 px-3 py-2 text-[13px] leading-5 text-v2-text-text-base">
        <ProviderModelIcon provider={{ id: "openai", name: "OpenAI" }} class="shrink-0" />
        <span class="min-w-0 flex-1 truncate">{language.t("dialog.model.chatgptPlan")}</span>
        <ExternalLink
          href="https://chatgpt.com/settings/usage"
          class="flex shrink-0 items-center gap-1 rounded-sm text-v2-text-text-muted no-underline hover:text-v2-text-text-base focus-visible:outline focus-visible:outline-2"
        >
          {language.t("dialog.model.chatgptManageUsage")}
          <Icon name="arrow-up-right" size="small" />
        </ExternalLink>
      </div>
    </>
  )
}

export function DialogSelectModel(props: { provider?: string; model?: ModelState }) {
  const dialog = useDialog()
  const language = useLanguage()

  const controller = createModelSelectorController({
    model: props.model,
    provider: () => props.provider,
    onSelect: () => dialog.close(),
  })

  const labels = createProviderLabels(controller.all)
  const [picker, setPicker] = createSignal(createModelPickerState())
  const send = (event: ModelPickerEvent) => setPicker((state) => transitionModelPicker(state, event))
  const view = createMemo(() => selectPickerView(picker()))
  const query = createMemo(() => selectPickerQuery(picker()))

  onMount(() => send({ type: "dialog.opened" }))

  const groups = createMemo(() => controller.groups(controller.models("")))

  const providerRows = createMemo<ProviderRow[]>(() => {
    const managed = labels.group()
    const workspaceIDs = labels.groupIDs()
    const workspaceGroups = groups().filter((group) => workspaceIDs.has(group.category))

    const direct = groups()
      .filter((group) => !workspaceIDs.has(group.category))
      .map((group): ProviderRow => ({
        type: "provider",
        id: group.category,
        provider: group.items[0].provider,
        name: labels.name(group.items[0].provider),
        count: group.items.length,
        providerIDs: [group.category],
      }))

    if (managed && workspaceGroups.length > 0) {
      direct.push({
        type: "provider",
        id: CONSOLE_GROUP_KEY,
        provider: managed.root,
        name: language.t("provider.connect.opencode.name"),
        workspace: managed.workspace,
        count: workspaceGroups.reduce((count, group) => count + group.items.length, 0),
        providerIDs: [...workspaceIDs],
      })
    }

    return direct.sort((a, b) => providerRank(a.provider.id) - providerRank(b.provider.id) || a.name.localeCompare(b.name))
  })

  const modelGroups = createMemo(() => {
    const current = view()

    if (current.type === "search") return controller.groups(controller.models(query()))

    if (current.type === "providers") return []

    return groups().filter((group) =>
      current.providerID === CONSOLE_GROUP_KEY
        ? labels.groupIDs().has(group.category)
        : group.category === current.providerID,
    )
  })

  return (
    <ProviderModelSections
      groups={modelGroups()}
      managed={labels.group()}
      picker={(sections) => (
        <ModelPickerDialog
          model={props.model}
          controller={controller}
          labels={labels}
          picker={picker}
          view={view}
          query={query}
          send={send}
          providers={providerRows}
          sections={sections}
        />
      )}
    />
  )
}

function ModelPickerDialog(props: {
  model?: ModelState
  controller: ReturnType<typeof createModelSelectorController>
  labels: ReturnType<typeof createProviderLabels>
  picker: () => ModelPickerState
  view: () => ReturnType<typeof selectPickerView>
  query: () => string
  send: (event: ModelPickerEvent) => void
  providers: () => ProviderRow[]
  sections: () => PickerSection<ModelItem>[]
}) {
  const dialog = useDialog()
  const language = useLanguage()
  const data = useData()
  const location = useWorkspaceLocation()
  const integrations = useIntegrations(() => location().directory)
  const accountActions = useProviderAccountActions(() => location().directory)

  const controller = props.controller
  const labels = props.labels

  // Memoize and fan out current model key once instead of recomputing selection per row on mount.
  const currentKey = createMemo(() => controller.current())
  const currentProvider = createMemo(() => controller.currentProvider())
  const isSelected = createSelector(currentKey)

  const chatgptPlan = createChatgptPlan(controller.current)
  const usage = createModelUsage({ refresh: true })

  const accounts = createMemo(() =>
    signInAccounts(providerAccounts(integrations.list().find((integration) => integration.id === CONSOLE_INTEGRATION))),
  )

  const go = () => !!labels.group()?.providers.some((provider) => provider.id === "opencode-go")

  // Loaded with the budgets above. Only a workspace the member subscribes to Go in has an allowance.
  const goUsage = () => data.location.usage.limits(location().ref)?.go

  const view = props.view
  const [collapsed, setCollapsed] = createStore<Record<string, boolean>>({})
  const searching = () => view().type === "search"
  const expanded = (section: string) => !section || !collapsed[section]
  const [flyout, setFlyout] = createSignal(createDialogFlyoutState())
  const [flyoutEl, setFlyoutEl] = createSignal<HTMLDivElement>()
  const remembered = new Map<string, string>()

  let list: SearchListHandle<PickerRow> | undefined
  let flyoutRef: HTMLDivElement | undefined
  let cachedFlyoutRect: FlyoutRect | undefined
  let pendingPlace: { attempt: number; id: string } | undefined
  let placeScheduled = false
  let scroller: HTMLDivElement | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let pointer: { x: number; y: number } | undefined

  // A row that still shows the same model in the same section keeps its object, so a narrower search re-renders none of
  // the rows that stay.
  const rows = createMemo((previous: ModelRow[]) => {
    const kept = new Map(previous.map((row) => [row.id, row]))
    const flat = searching()

    return props.sections().flatMap((section) =>
      section.items.map((item): ModelRow => {
        const row = kept.get(modelKey(item))
        const sectionKey = flat ? "" : section.key
        const list = flat ? undefined : section.list
        const workspace = flat ? undefined : section.workspace

        return row?.item === item &&
          row.section === sectionKey &&
          row.list === list &&
          row.workspace === workspace
          ? row
          : { type: "model", id: modelKey(item), item, section: sectionKey, list, workspace }
      }),
    )
  }, [])

  const rowItem = (id: string) => rows().find((row) => row.id === id && expanded(row.section))?.item
  const flyoutId = createMemo(() => selectFlyoutOpenId(flyout()))

  const flyoutItem = () => {
    const id = flyoutId()

    const item = id ? rowItem(id) : undefined

    return item && Object.keys(item.variants ?? {}).length > 0 ? item : undefined
  }

  const menu = createMemo(() => selectFlyoutMenu(flyout()))
  const menuKeys = createMemo(() => selectFlyoutMenuKeys(flyout()))

  const menuOptions = (item: ModelItem) => thinkingMenu(Object.keys(item.variants ?? {}), controller.variant(item))

  const effectiveVariant = (item: ModelItem) =>
    controller.variant(item) ?? defaultThinkingVariant(Object.keys(item.variants ?? {}))

  const setSearch = (value: string) => {
    props.send({ type: "search.changed", query: value })
    const active = list?.active()
    dispatch({ type: "keyboard", id: active?.type === "model" ? active.id : undefined, repeat: false })
  }

  const select = (item: ModelItem, variant?: string | null) => {
    pendingPlace = undefined
    dispatch({ type: "dismissed" })
    controller.select(
      item,
      variant === undefined ? (controller.variant(item) ?? defaultThinkingVariant(Object.keys(item.variants ?? {}))) : variant,
    )
  }

  const activateMenu = (item: ModelItem, index: number) => {
    const options = menuOptions(item)

    const option = options[index]

    if (!option) return

    if (option.type === "level") return select(item, option.value)
    const current = controller.variant(item)

    if (current !== "none") {
      const previous = current ?? defaultThinkingVariant(Object.keys(item.variants ?? {}))

      if (previous) remembered.set(modelKey(item), previous)
      controller.setVariant(item, "none")

      return
    }

    const next = remembered.get(modelKey(item)) ?? defaultThinkingVariant(Object.keys(item.variants ?? {}))

    if (next) controller.setVariant(item, next)
  }

  const variantLabel = (item: ModelItem) => {
    const variant = controller.variant(item)

    if (variant === "none") return language.t("model.thinking.off")

    if (variant === "thinking") return language.t("model.thinking.on")

    return variant ?? defaultThinkingVariant(Object.keys(item.variants ?? {}))
  }

  const navigate = (event: { type: "provider.opened"; providerID: string } | { type: "list.back" }) => {
    batch(() => {
      dispatch({ type: "keyboard", id: undefined, repeat: false })
      list?.setActive(undefined)
      props.send(event)
    })
    viewportEl?.scrollTo({ top: 0 })
  }

  const manage = async () => {
    const { DialogManageModels } = await import("./manage")
    void dialog.show(() => <DialogManageModels />)
  }

  const connect = async () => {
    const { DialogConnectProvider } = await import("@/providers/connect/dialog")
    // The model chosen after connecting applies to this composer.
    void dialog.show(() => <DialogConnectProvider directory={location().directory} selection={props.model} />)
  }

  // Add account signs in to another OpenCode account; Manage accounts opens OpenCode's accounts.
  const connectOpenCode = async (accounts: boolean) => {
    const { DialogConnectProvider, useProviderConnectController } = await import("@/providers/connect/dialog")
    const controller = useProviderConnectController()
    controller.select(CONSOLE_INTEGRATION)
    void dialog.show(() => (
      <DialogConnectProvider
        directory={location().directory}
        controller={controller}
        accounts={accounts}
        selection={props.model}
      />
    ))
  }

  const flyoutRect = () => cachedFlyoutRect ?? (flyoutRef?.isConnected ? flyoutRef.getBoundingClientRect() : undefined)

  const measure = (id: string) => {
    const row = scroller?.querySelector<HTMLElement>(
      `[data-slot="search-list-row"][data-option-key="${CSS.escape(id)}"]`,
    )

    if (!row?.closest('[data-slot="dialog-container"]')) return undefined
    const rendered = flyoutRef?.isConnected ? flyoutRef : undefined

    const position = placeFlyout(
      row.getBoundingClientRect(),
      row.closest("[data-dialog-layer]")?.getBoundingClientRect(),
      language.direction() === "rtl",
      rendered?.offsetHeight ?? 0,
    )

    if (!rendered) return position
    // A fixed element is placed against the viewport unless an ancestor contains it, as a component preview that holds
    // its dialogs does. Measured against the position it rendered at.
    const rect = rendered.getBoundingClientRect()
    const x = rect.left - parseFloat(rendered.style.left)
    const y = rect.top - parseFloat(rendered.style.top)
    const placed = x || y ? { left: position.left - x, top: position.top - y } : position
    const left = placed.left + x
    const top = placed.top + y
    cachedFlyoutRect = { left, right: left + rect.width, top, bottom: top + rect.height }

    return placed
  }

  const dispatch = (event: DialogFlyoutEvent) => {
    const next = transitionDialogFlyout(untrack(flyout), event)
    setFlyout(next.state)
    next.effects.forEach(runFlyoutEffect)
  }

  const flushPlace = () => {
    placeScheduled = false
    const pending = pendingPlace
    pendingPlace = undefined

    if (!pending || dialog.closing) return

    const state = untrack(flyout)

    if (state.status !== "open" || state.attempt !== pending.attempt) return
    dispatch({ type: "placed", attempt: pending.attempt, position: measure(pending.id) })
  }

  const runFlyoutEffect = (effect: DialogFlyoutEffect) => {
    if (effect.type === "activate") return list?.setActive(`model:${effect.id}`, "pointer")

    if (effect.type === "cancel") return clearTimeout(timer)

    if (effect.type === "schedule") {
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (effect.kind === "open") return dispatch({ type: "open.due", attempt: effect.attempt })

        if (effect.kind === "aim") return dispatch({ type: "aim.due", attempt: effect.attempt, point: pointer })
        dispatch({ type: "warm.expired", attempt: effect.attempt })
      }, effect.delayMs)

      return
    }

    // Coalesce placement into one microtask so ArrowDown (claim + highlight + reveal) measures once after scrolling.
    pendingPlace = { attempt: effect.attempt, id: effect.id }

    if (placeScheduled) return
    placeScheduled = true
    queueMicrotask(flushPlace)
  }

  createEffect(() => {
    if (flyoutItem()) return
    flyoutRef = undefined
    cachedFlyoutRect = undefined
    setFlyoutEl(undefined)
  })

  // Refine placement once the flyout has laid out or its height changes, without forcing a second synchronous layout.
  createResizeObserver(flyoutEl, () => {
    const state = untrack(flyout)

    if (state.status !== "open") return
    dispatch({ type: "placed", attempt: state.attempt, position: measure(state.id) })
  })

  onCleanup(() => {
    clearTimeout(timer)
    pendingPlace = undefined
    dispatch({ type: "disposed" })
  })

  createEventListener(document, "pointermove", (event: PointerEvent) => {
    pointer = { x: event.clientX, y: event.clientY }
  })

  type HeaderMetric = {
    header: HTMLElement
    label: HTMLElement | undefined
    labelTop: number
    labelHeight: number
    headerHeight: number
    firstRow: Element | null
    opacity: string
    stuck: boolean
    fade: string
  }

  let viewportEl: HTMLElement | undefined
  let headerMetrics: HeaderMetric[] | undefined
  let headersDirty = false

  const readHeaders = () => {
    const viewport = viewportEl ?? scroller?.querySelector<HTMLElement>('[data-slot="search-list-scroll"]') ?? undefined

    if (!viewport) return undefined
    viewportEl = viewport

    // At the top, before any scroll has faded a label, the first header is the stuck one and nothing is faded. Marking
    // it needs no layout read, so opening the dialog or changing its rows does not measure every header.
    if (!headerMetrics && !headersDirty && viewport.scrollTop === 0) {
      const first = viewport.querySelector<HTMLElement>('[data-slot="search-list-header"]')

      // A header keeps its element when sections come and go above it.
      viewport
        .querySelectorAll<HTMLElement>('[data-slot="search-list-header"][data-stuck]')
        .forEach((header) => header.toggleAttribute("data-stuck", header === first))
      first?.toggleAttribute("data-stuck", true)

      return undefined
    }

    if (!headerMetrics) {
      headerMetrics = [...viewport.querySelectorAll<HTMLElement>('[data-slot="search-list-header"]')].map((header) => {
        const label = header.querySelector<HTMLElement>('[data-slot="model-dialog-header-label"]') ?? undefined

        return {
          header,
          label,
          labelTop: label?.offsetTop ?? 0,
          labelHeight: label?.offsetHeight ?? 0,
          headerHeight: header.offsetHeight,
          firstRow: header.nextElementSibling,
          opacity: label?.style.opacity || "1",
          stuck: header.hasAttribute("data-stuck"),
          fade: header.style.getPropertyValue("--model-dialog-header-fade") || "0",
        }
      })
    }

    const origin = viewport.getBoundingClientRect().top
    const tops = headerMetrics.map((entry) => entry.header.getBoundingClientRect().top - origin)
    const stuck = tops.findLastIndex((top) => top < 0.5)
    const stuckEntry = stuck >= 0 ? headerMetrics[stuck] : undefined

    // How far the rows under the stuck header have scrolled beneath it, from where its first row rests.
    const hidden =
      stuckEntry && stuckEntry.firstRow
        ? stuckEntry.headerHeight + 4 - (stuckEntry.firstRow.getBoundingClientRect().top - origin)
        : 0

    return { entries: headerMetrics, tops, stuck, hidden }
  }

  const applyHeaders = (measured: ReturnType<typeof readHeaders>) => {
    if (!measured) return

    measured.entries.forEach((entry, index) => {
      if (entry.label) {
        const nextTop = measured.tops[index + 1]
        const nextEntry = measured.entries[index + 1]

        const opacity =
          nextTop === undefined || !nextEntry?.label
            ? "1"
            : String(round(clamp((nextTop + nextEntry.labelTop - entry.labelTop - entry.labelHeight) / 16)))

        if (entry.opacity !== opacity) {
          headersDirty = true
          entry.opacity = opacity
          entry.label.style.setProperty("opacity", opacity)
        }
      }

      const isStuck = index === measured.stuck

      if (entry.stuck !== isStuck) {
        headersDirty = true
        entry.stuck = isStuck
        entry.header.toggleAttribute("data-stuck", isStuck)
      }

      if (!isStuck) return

      const fade = String(round(clamp(measured.hidden / 16)))

      if (entry.fade !== fade) {
        headersDirty = true
        entry.fade = fade
        entry.header.style.setProperty("--model-dialog-header-fade", fade)
      }
    })
  }

  // As on the home page, every header sticks for the whole list, so the next one slides over the stuck one while the
  // stuck label fades out over 16px. The topmost stuck header also fades a gradient in as rows scroll beneath it.
  const fadeHeaders = () => applyHeaders(readHeaders())

  // Scrolling moves rows under a still cursor without a pointer event. All reads (hit-test + header rects) run first on
  // clean layout before any style writes or flyout transitions.
  const onListScroll = () => {
    const followsPointer = selectFlyoutFollowsPointer(untrack(flyout))
    const point = followsPointer ? pointer : undefined

    const row = point
      ? document.elementFromPoint(point.x, point.y)?.closest<HTMLElement>('[data-slot="search-list-row"]')
      : undefined

    const id = row?.dataset.optionKey
    const target = point && row && id && scroller?.contains(row) ? { id, point } : undefined
    const measured = readHeaders()

    applyHeaders(measured)
    dispatch({ type: "scrolled", target: followsPointer ? target : undefined })
  }

  // Searching or collapsing a section can move the headers without scrolling.
  createEffect(
    on([rows, () => Object.values(collapsed)], () => {
      headerMetrics = undefined
      const frame = requestAnimationFrame(fadeHeaders)
      onCleanup(() => cancelAnimationFrame(frame))
    }),
  )

  // The flyout's row left the results, such as when the models change, so it would be left beside nothing.
  createEffect(() => {
    if (flyoutId() && !flyoutItem()) dispatch({ type: "dismissed" })
  })

  createEffect(() => {
    if (!flyoutId()) return

    // Outside the rows, such as the gap before the flyout, leaving the triangle closes it.
    createEventListener(document, "pointermove", (event: PointerEvent) => {
      const target = event.target

      if (target instanceof Element && target.closest('[data-slot="search-list-row"]')) return

      if (target instanceof Node && flyoutRef?.contains(target)) return
      dispatch({ type: "pointer.outside", point: { x: event.clientX, y: event.clientY }, flyout: flyoutRect() })
    })
  })

  // The search field keeps focus for the dialog's life: a click anywhere else in the dialog, the rows, the scroll area
  // or the flyout, leaves it there, so the arrow keys always move the highlight instead of scrolling a container.
  // Tab still reaches the search row's buttons and the Back button.
  const field = () => scroller?.querySelector<HTMLInputElement>('[data-slot="text-input-v2-input"]') ?? undefined

  const searchButton = (target: EventTarget | null) =>
    target instanceof Element && !!scroller?.contains(target.closest('[data-slot="text-input-v2-trailing"]'))

  const headerTrigger = (target: EventTarget | null): target is HTMLElement =>
    target instanceof HTMLElement &&
    target.matches(
      '[data-slot="model-dialog-account"], [data-slot="go-meter-trigger"], button[data-slot="model-dialog-header-line"], [data-slot="model-dialog-section-toggle"], [data-slot="model-dialog-back"]',
    )

  const inDialog = (target: EventTarget | null) =>
    target instanceof Node &&
    (!!scroller?.closest('[data-slot="dialog-container"]')?.contains(target) || !!flyoutRef?.contains(target))

  createEventListener(
    document,
    "mousedown",
    (event: MouseEvent) => {
      if (inDialog(event.target) && event.target !== field()) event.preventDefault()
    },
    { capture: true },
  )

  createEventListener(document, "focusin", (event: FocusEvent) => {
    const target = event.target

    // The header's controls keep focus they got from the keyboard. Closing a menu after a
    // click returns focus to the trigger without the ring, and Kobalte focuses it once more right after, so the field
    // takes focus back once both have run.
    if (headerTrigger(target)) {
      if (!target.matches(":focus-visible"))
        queueMicrotask(() => {
          if (document.activeElement === target) field()?.focus({ preventScroll: true })
        })

      return
    }

    if (inDialog(target) && target !== field() && !searchButton(target)) field()?.focus({ preventScroll: true })
  })

  // The flyout is placed once when it opens, so moving the rows under it closes it instead.
  createEventListener(window, "resize", () => dispatch({ type: "dismissed" }))

  const back = () => {
    field()?.focus({ preventScroll: true })
    navigate({ type: "list.back" })
  }

  const onBackKey = (event: KeyboardEvent) => {
    if (view().type !== "models" || event.defaultPrevented || event.isComposing) return

    if (event.ctrlKey || event.metaKey || event.shiftKey) return

    if (event.target instanceof Element && event.target.closest('[data-component="menu-v2-content"]')) return

    if (event.altKey ? event.key !== "ArrowUp" : event.key !== "Escape" && event.key !== "Backspace") return
    event.preventDefault()
    back()
  }

  const onKeyDown = (event: KeyboardEvent, active: PickerRow | undefined) => {
    if (event.key === "ArrowUp" && event.altKey) return onBackKey(event)
    const item = flyoutItem()
    const index = menuKeys()

    // In the flyout's menu, the arrows move through its items until the back arrow returns to the rows.
    if (item && index !== undefined && !event.metaKey && !event.altKey && !event.ctrlKey) {
      const back = language.direction() === "rtl" ? "ArrowRight" : "ArrowLeft"
      const count = menuOptions(item).length

      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault()
        const step = event.key === "ArrowDown" ? 1 : -1
        dispatch({ type: "menu.highlighted", index: (index + step + count) % count, input: "keyboard" })

        return
      }

      // Escape leaves the menu, not the dialog (see `data-owns-escape` on the body).
      if (event.key === back || event.key === "Escape") {
        event.preventDefault()
        dispatch({ type: "menu.highlighted", index: undefined, input: "keyboard" })

        return
      }

      if (event.key === "Enter") {
        event.preventDefault()
        activateMenu(item, index)

        return
      }

      if (event.key === "ArrowLeft" || event.key === "ArrowRight") return event.preventDefault()
    }

    onBackKey(event)

    if (event.defaultPrevented || event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return

    if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Home" || event.key === "End") {
      props.send({ type: "search.navigated" })

      if (active?.type === "model") dispatch({ type: "keyboard", id: active.id, repeat: event.repeat })

      return
    }

    // While searching, the forward arrow edits the query until the arrows have moved through the results.
    const forward = language.direction() === "rtl" ? "ArrowLeft" : "ArrowRight"

    if (event.key !== forward || !active) return

    if (active.type === "provider") {
      event.preventDefault()
      navigate({ type: "provider.opened", providerID: active.id })

      return
    }

    if (!selectPickerCanEnterFlyout(props.picker()) || menuOptions(active.item).length === 0) return
    event.preventDefault()
    const options = menuOptions(active.item)
    dispatch({
      type: "menu.entered",
      id: active.id,
      index: Math.max(0, options.findIndex((option) => option.type === "level" && option.value === effectiveVariant(active.item))),
    })
  }

  const ProviderOption = (row: { provider: ProviderRow; attrs: SearchListRow }) => {
    const selected = () => row.provider.providerIDs.some((id) => id === currentProvider())

    return (
      <button type="button" {...row.attrs} tabIndex={-1} aria-current={selected() ? "true" : undefined}>
        <ProviderModelIcon provider={row.provider.provider} class="shrink-0" />
        <span data-slot="model-dialog-name">
          <bdi class="min-w-0 truncate">{row.provider.name}</bdi>
          <Show when={row.provider.workspace}>
            {(workspace) => <Badge class="shrink-0">{workspace()}</Badge>}
          </Show>
        </span>
        <span class="shrink-0 text-v2-text-text-muted tabular-nums">
          {language.plural("dialog.model.provider.count", row.provider.count)}
        </span>
        <span data-slot="model-dialog-check">
          <Show when={selected()}>
            <Icon name="check" />
          </Show>
        </span>
        <Icon name="chevron-right" class="shrink-0 text-v2-icon-icon-muted rtl:rotate-180" />
      </button>
    )
  }

  const ModelOption = (row: { model: ModelRow; attrs: SearchListRow }) => {
    const item = () => row.model.item
    const selected = () => isSelected(row.model.id)
    const active = () => row.attrs["data-active"] !== undefined
    const budget = createMemo(() => usage(item()))

    return (
      <button
        type="button"
        {...row.attrs}
        // The highlight moves with the arrow keys while the search field keeps focus, so Tab skips the rows and reaches
        // the controls among them, such as the OpenCode account menu.
        tabIndex={-1}
        data-option-key={row.model.id}
        aria-current={selected() ? "true" : undefined}
        onMouseMove={(event) => {
          // A still cursor must not take the highlight while the arrow keys scroll rows beneath it.
          if (event.movementX === 0 && event.movementY === 0) return

          dispatch({
            type: "row.moved",
            id: row.model.id,
            activeId: list?.active()?.id,
            point: { x: event.clientX, y: event.clientY },
            flyout: flyoutRect(),
          })
        }}
        onMouseLeave={(event) => {
          const target = event.relatedTarget

          const into =
            target instanceof Element && target.closest('[data-slot="search-list-row"]')
              ? "row"
              : target instanceof Node && flyoutRef?.contains(target)
                ? "flyout"
                : "outside"

          dispatch({ type: "row.left", into, point: { x: event.clientX, y: event.clientY }, flyout: flyoutRect() })
        }}
      >
        <span data-slot="model-dialog-check">
          <Show when={selected()}>
            <Icon name="check" />
          </Show>
        </span>
        <span data-slot="model-dialog-name">
          <span class="min-w-0 truncate">
            <SearchHighlight text={item().name} />
          </span>
          <Show when={searching()}>
            <bdi class="min-w-0 shrink-[999] truncate text-v2-text-text-faint">{labels.name(item().provider)}</bdi>
            <Show when={labels.workspace(item().provider)}>
              {(workspace) => <Badge class="shrink-0">{workspace()}</Badge>}
            </Show>
          </Show>
          {/* The Free group's header already says so. */}
          <Show when={isFreeModel(item()) && row.model.list !== "free"}>
            <Badge class="shrink-0">{language.t("model.tag.free")}</Badge>
          </Show>
          <Show when={item().latest}>
            <Badge class="shrink-0">{language.t("model.tag.latest")}</Badge>
          </Show>
        </span>
        {/* The active row shows its variant instead; its flyout leads with the budget. */}
        <Show when={!active() && budget()}>
          {(value) => (
            <span data-slot="model-dialog-variant">
              <ModelUsageTag usage={value()} />
              {/* Holds the chevron's space, so the tag ends where the active row's variant label does. */}
              <Icon name="chevron-right" class="invisible" />
            </span>
          )}
        </Show>
        <Show when={active() && Object.keys(item().variants ?? {}).length > 0}>
          <span data-slot="model-dialog-variant">
            <span class="truncate capitalize">
              {variantLabel(item())}
            </span>
            <Icon name="chevron-right" />
          </span>
        </Show>
      </button>
    )
  }

  return (
    <Dialog class="command-palette model-dialog" size="large" fit>
      <div class="sr-only">
        <DialogTitle>{language.t("dialog.model.select.title")}</DialogTitle>
      </div>
      <DialogBody class="command-palette-body">
        {/* Scrolling moves the flyout's row away without a pointer event, which would leave it detached. */}
        {/* Escape leaves the entered flyout or provider's model list before closing the dialog. */}
        <div
          class="contents"
          data-model-picker-view={view().type}
          data-owns-escape={menuKeys() !== undefined || view().type === "models" ? "" : undefined}
          onKeyDown={onBackKey}
          ref={(element) => {
            scroller = element
            // A wheel scroll is the pointer's, so the highlight and flyout follow the row under it.
            createEventListener(element, "wheel", () => dispatch({ type: "wheel" }), { passive: true })
            // So is dragging the scrollbar, which would otherwise carry a keyboard flyout away with its row.
            createEventListener(element, "pointerdown", (event: PointerEvent) => {
              if (event.target instanceof Element && event.target.closest('[data-slot="menu-scroll-thumb"]'))
                dispatch({ type: "wheel" })
            })
          }}
        >
          <SearchList
            ref={(handle) => (list = handle)}
            topFade={false}
            onScroll={onListScroll}
            onActive={(row) => dispatch({ type: "highlighted", id: row?.type === "model" ? row.id : undefined })}
            query={props.query()}
            onQuery={setSearch}
            placeholder={language.t("dialog.model.search.placeholder")}
            label={view().type === "providers" ? language.t("dialog.model.providers") : undefined}
            field={(field) => (
              <>
                <div data-slot="search-list-search">
                  <TextInput
                    {...field}
                    value={props.query()}
                    autofocus
                    autocomplete="off"
                    autocorrect="off"
                    autocapitalize="off"
                    spellcheck={false}
                    appearance="large"
                    placeholder={language.t("dialog.model.search.placeholder")}
                    aria-label={language.t("dialog.model.search.placeholder")}
                    leadingIcon={<Icon name="magnifying-glass" />}
                    trailing={
                      <>
                        <Tooltip
                          placement="top"
                          gutter={4}
                          value={language.t("command.provider.connect")}
                          ignoreSafeArea={false}
                        >
                          <IconButton
                            variant="ghost-muted"
                            icon={<Icon name="plus" />}
                            aria-label={language.t("command.provider.connect")}
                            onClick={connect}
                          />
                        </Tooltip>
                        <Tooltip
                          placement="top"
                          gutter={4}
                          value={language.t("dialog.model.manage")}
                          ignoreSafeArea={false}
                        >
                          <IconButton
                            variant="ghost-muted"
                            icon={<Icon name="sliders" />}
                            aria-label={language.t("dialog.model.manage")}
                            onClick={manage}
                          />
                        </Tooltip>
                      </>
                    }
                  />
                </div>
                <Show when={view().type === "models"}>
                  <Button
                    variant="ghost-muted"
                    data-slot="model-dialog-back"
                    class="mx-1.5 my-0.5 shrink-0 !justify-start"
                    aria-keyshortcuts="Alt+ArrowUp"
                    onClick={back}
                  >
                    <Icon name="chevron-left" class="shrink-0 rtl:rotate-180" />
                    <span class="min-w-0 flex-1 truncate text-start">{language.t("dialog.model.backToProviders")}</span>
                    <Keybind
                      keys={formatKeybindParts("alt+up", language.t)}
                      variant="neutral"
                      class="shrink-0"
                      aria-hidden="true"
                    />
                  </Button>
                </Show>
              </>
            )}
            items={view().type === "providers" ? props.providers() : rows()}
            key={(row) => `${row.type}:${row.id}`}
            section={(row) => (row.type === "model" ? row.section : "")}
            collapsed={(section) => !expanded(section)}
            header={(row) => row.type === "model" && row.section ? (
              <span data-slot="model-dialog-header-label" class="flex min-w-0 flex-1 flex-col">
                <Show when={row.workspace === "lead" && labels.group()}>
                  {(group) => (
                    <span class="flex min-w-0 items-center gap-1.5">
                      <span class="min-w-0 flex-1">
                        <WorkspaceHeader
                          workspace={group().workspace}
                          accounts={accounts()}
                          go={go()}
                          usage={goUsage()}
                          onActivate={(account) =>
                            void accountActions.activate({
                              integrationID: CONSOLE_INTEGRATION,
                              provider: language.t("provider.connect.opencode.name"),
                              account,
                            })
                          }
                          onAdd={() => void connectOpenCode(false)}
                          onManage={() => void connectOpenCode(true)}
                          onViewUsage={() => void dialog.show(() => <DialogUsage location={location().ref} />)}
                        />
                      </span>
                      <button
                        type="button"
                        data-slot="model-dialog-section-toggle"
                        class="flex min-h-[18px] shrink-0 items-center rounded-sm"
                        aria-expanded={expanded(row.section)}
                        aria-label={language.t("dialog.model.section.toggle")}
                        onClick={() => setCollapsed(row.section, (value) => !value)}
                      >
                        <Icon
                          name="chevron-down"
                          size="small"
                          class="shrink-0"
                          classList={{ "-rotate-90": !expanded(row.section), "rtl:rotate-90": !expanded(row.section) }}
                        />
                      </button>
                    </span>
                  )}
                </Show>
                {/* OpenCode's own models sit right under the group's header, which also heads Go's when they lead. */}
                <Show
                  when={
                    !(
                      row.workspace === "lead" &&
                      (row.item.provider.id === "opencode" || row.item.provider.id === "opencode-go")
                    )
                  }
                >
                  <button
                    type="button"
                    data-slot="model-dialog-header-line"
                    data-sub={row.workspace === "lead" ? "" : undefined}
                    class="flex w-full min-w-0 items-center gap-1.5 rounded-sm text-start focus-visible:-outline-offset-2"
                    aria-expanded={expanded(row.section)}
                    aria-label={language.t("dialog.model.section.toggle")}
                    onClick={() => setCollapsed(row.section, (value) => !value)}
                  >
                    <span class="min-w-0 truncate">
                      {row.list
                        ? language.t("dialog.model.group.free")
                        : row.workspace && row.item.provider.id === "opencode-go"
                          ? language.t("dialog.model.group.go")
                          : labels.name(row.item.provider)}
                    </span>
                    <Show when={!row.list && labels.workspace(row.item.provider)}>
                      {(workspace) => <Badge class="shrink-0">{workspace()}</Badge>}
                    </Show>
                    <Icon
                      name="chevron-down"
                      size="small"
                      class="ms-auto shrink-0"
                      classList={{ "-rotate-90": !expanded(row.section), "rtl:rotate-90": !expanded(row.section) }}
                    />
                  </button>
                </Show>
              </span>
            ) : undefined}
            empty={language.t("dialog.model.empty")}
            onSelect={(row) => {
              if (row.type === "provider") return navigate({ type: "provider.opened", providerID: row.id })
              select(row.item)
            }}
            onKeyDown={onKeyDown}
          >
            {(row, attrs) => {
              const provider = () => {
                const entry = row()

                return entry.type === "provider" ? entry : undefined
              }

              const model = () => {
                const entry = row()

                return entry.type === "model" ? entry : undefined
              }

              return (
                <Switch>
                  <Match when={provider()}>
                    {(option) => <ProviderOption provider={option()} attrs={attrs} />}
                  </Match>
                  <Match when={model()}>
                    {(option) => <ModelOption model={option()} attrs={attrs} />}
                  </Match>
                </Switch>
              )
            }}
          </SearchList>
        </div>
        <Show when={chatgptPlan()}>
          <ChatgptPlanFooter />
        </Show>
      </DialogBody>
      {/* Stays in the dialog while the flyout comes and goes: adding or removing a child of the dialog restyles every row. */}
      <div class="contents">
        <Show when={flyoutItem()}>
          {(item) => (
            // Inside the dialog content, so clicks here are not outside clicks that dismiss the dialog.
            <div
              ref={(element) => {
                flyoutRef = element
                setFlyoutEl(element)
              }}
              data-component="menu-v2-content"
              data-slot="model-dialog-flyout"
              style={{
                left: `${selectFlyoutPosition(flyout())?.left ?? 0}px`,
                top: `${selectFlyoutPosition(flyout())?.top ?? 0}px`,
              }}
              onMouseEnter={() => dispatch({ type: "flyout.entered" })}
            >
              <MenuScroll>
                <Show when={usage(item())}>
                  {(value) => (
                    <>
                      <div
                        data-slot="model-dialog-flyout-usage"
                        class="cursor-default px-3 py-1.5 font-[440] tabular-nums select-none"
                      >
                        <div
                          class="text-[13px] leading-5"
                          classList={{
                            "text-v2-state-fg-danger": value().reached,
                            "text-v2-text-text-base": !value().reached,
                          }}
                        >
                          {value().label}
                        </div>
                        <div class="text-[12px] leading-5 text-v2-text-text-muted">
                          {language.t("usage.footer.resets", { time: value().resets })}
                        </div>
                      </div>
                      <div data-slot="menu-v2-separator" role="separator" />
                    </>
                  )}
                </Show>
                <For each={menuOptions(item())}>
                  {(value, index) => (
                    <div
                      data-component="menu-v2-item"
                      role={value.type === "switch" ? "menuitemcheckbox" : "menuitemradio"}
                      aria-checked={value.type === "switch" ? controller.variant(item()) !== "none" : effectiveVariant(item()) === value.value}
                      data-checked={(value.type === "switch" ? controller.variant(item()) !== "none" : effectiveVariant(item()) === value.value) ? "" : undefined}
                      data-highlighted={menu() === index() ? "" : undefined}
                      onMouseEnter={() => dispatch({ type: "menu.highlighted", index: index(), input: "pointer" })}
                      onMouseLeave={() => dispatch({ type: "menu.highlighted", index: undefined, input: "pointer" })}
                      onClick={() => activateMenu(item(), index())}
                    >
                      <span data-slot="menu-v2-item-content" class="capitalize">
                        {value.type === "switch" ? language.t("model.thinking.label") : value.value}
                      </span>
                      <span
                        data-slot="menu-v2-item-indicator"
                        data-checked={(value.type === "switch" ? controller.variant(item()) !== "none" : effectiveVariant(item()) === value.value) ? "" : undefined}
                      >
                        <Icon name="check" />
                      </span>
                    </div>
                  )}
                </For>
                <div data-slot="menu-v2-separator" role="separator" />
                {/* The full name, "Workspace / Provider", where a workspace badge tells the connections apart. */}
                <ModelDetails
                  model={item()}
                  provider={labels.workspace(item().provider) ? item().provider.name : labels.name(item().provider)}
                  compact
                  standalone
                />
              </MenuScroll>
            </div>
          )}
        </Show>
      </div>
    </Dialog>
  )
}
