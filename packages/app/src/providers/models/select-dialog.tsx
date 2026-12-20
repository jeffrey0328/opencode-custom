import { Popover } from "@kobalte/core/popover"
import {
  batch,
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
import type { IntegrationInfo } from "@opencode/client/promise"
import { isFreeModel } from "@/providers/models/models"
import { useDialog, useDialogLayer } from "@opencode/ui/context/dialog"
import { popularProviders } from "@/providers/catalog/providers"
import { Button } from "@opencode/ui/button"
import { Badge } from "@opencode/ui/badge"
import { Dialog, DialogBody, DialogTitle } from "@opencode/ui/dialog"
import { Icon } from "@opencode/ui/icon"
import { IconButton } from "@opencode/ui/icon-button"
import { Keybind } from "@opencode/ui/keybind"
import { Loader } from "@opencode/ui/loader"
import { Menu } from "@opencode/ui/menu"
import { MenuScroll } from "@opencode/ui/menu-scroll"
import { SearchHighlight, SearchList, type SearchListHandle, type SearchListRow } from "@opencode/ui/search-list"
import { TextInput } from "@opencode/ui/text-input"
import { useLanguage } from "@/runtime/i18n/language"
import { ExternalLink } from "@/runtime/platform/external-link"
import { useData } from "@/runtime/server/current"
import { useServerSDK } from "@/runtime/server/client"
import { useWorkspaceLocation } from "@/workspaces/location"
import { createModelUsage, ModelUsageTag } from "@/usage/model"
import { DialogUsage } from "@/usage/dialog"
import {
  createModelDrawerState,
  createModelPickerState,
  selectDrawerLoaded,
  selectDrawerOpen,
  selectDrawerRestoreTrigger,
  selectPickerQuery,
  selectPickerView,
  transitionModelDrawer,
  transitionModelPicker,
  type ModelDrawerEvent,
  type ModelPickerEvent,
} from "./select-dialog-machine"
import { formatKeybindParts } from "@/shell/commands/command"
import { createEventListener } from "@solid-primitives/event-listener"
import { matchesModelSearch } from "./search"
import {
  CONSOLE_GROUP_KEY,
  consoleModelGroup,
  ProviderModelIcon,
  ProviderModelSections,
} from "@/providers/models/provider-group"
import { consoleProviderName } from "@/providers/catalog/console"
import { useIntegrations } from "@/providers/catalog/integrations"
import { CONSOLE_INTEGRATION } from "@/providers/connect/dialog-machine"
import {
  providerAccountLabels,
  providerAccounts,
  providerConnectionName,
  providerEnvConnections,
  type ProviderAccount,
} from "@/settings/providers/accounts"
import { useProviderAccountActions } from "@/settings/providers/account-actions"
import { DialogConfirmProviderRemoval } from "@/settings/providers/confirm-removal"
import { customProviderDefinition } from "@/settings/providers/custom"
import { connectionModels } from "@/settings/providers/model-parameters"
import { createExtensionLoad } from "@/settings/extension-load"
import { signInAccounts, type PickerSection } from "./picker-sections"
import { ProviderAccountMenu, WorkspaceHeader } from "./picker-header"
import { defaultThinkingVariant, thinkingLevelLabelKey } from "./thinking-menu"
import { useProviderNames } from "@/providers/names"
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

function selectFirstModelForProvider(selection: ModelState | undefined, providerID: string) {
  const first = selection
    ?.list()
    .find((item) => item.provider.id === providerID || item.provider.integrationID === providerID)

  if (!first) return

  selection?.set({ providerID: first.provider.id, modelID: first.id }, { recent: true })
}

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
    const add = await import("@/settings/providers/add-provider")

    // The same add flow as Settings: presets, or the complete custom form.
    void dialog.show(() => (
      <add.DialogAddProvider
        directory={location().directory}
        onConnected={(providerID) => selectFirstModelForProvider(props.model, providerID)}
      />
    ))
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
  const [query, setQuery] = createSignal("")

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
    provider: () => props.provider ?? activeProvider(),
    catalog: "available",
    onSelect: () => undefined,
  })

  const providers = () =>
    picker.groups(picker.models("")).map((group) => ({
      id: group.category,
      label: group.items[0]?.provider.name ?? group.category,
      count: group.items.length,
    }))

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
            setQuery("")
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
              <label class="phone-model-search">
                <Icon name="magnifying-glass" />
                <input
                  type="search"
                  placeholder={language.t("dialog.model.search.placeholder")}
                  aria-label={language.t("dialog.model.search.placeholder")}
                  value={query()}
                  onInput={(event) => setQuery(event.currentTarget.value)}
                />
              </label>
              <MenuScroll class="phone-model-rows" viewportClass="max-h-[30dvh]">
                <Show keyed when={activeProvider()}>
                  {(providerID) => (
                    <Button
                      variant="ghost"
                      class="mb-1 min-h-10 w-full !justify-start"
                      onClick={() => {
                        setQuery("")
                        setProviderStage({ type: "provider" })
                      }}
                    >
                      <Icon name="chevron-left" />
                      {providers().find((item) => item.id === providerID)?.label}
                    </Button>
                  )}
                </Show>
                <Show
                  when={activeProvider() || query().trim()}
                  fallback={
                    <For each={providers()}>
                      {(item) => (
                        <button
                          type="button"
                          aria-label={item.label}
                          onClick={() => setProviderStage({ type: "models", id: item.id })}
                        >
                          <span>
                            {item.label}
                            <small>{language.plural("dialog.model.provider.count", item.count)}</small>
                          </span>
                          <Icon name="phone-chevron-right" class="size-[18px]" />
                        </button>
                      )}
                    </For>
                  }
                >
                  <For each={picker.models(query())} fallback={<p class="p-3">{language.t("dialog.model.empty")}</p>}>
                    {(item) => (
                      <button
                        type="button"
                        aria-pressed={picker.current() === modelKey(item)}
                        onClick={() => {
                          dispatch({ type: "action.selected", action: "select" })
                          picker.select(item)
                        }}
                      >
                        <span>
                          {item.name}
                          <Show when={!activeProvider()}>
                            <small>{item.provider.name}</small>
                          </Show>
                        </span>
                        <Show when={picker.current() === modelKey(item)}>
                          <Icon name="phone-check" class="size-5 text-[color:var(--phone-accent)]" />
                        </Show>
                      </button>
                    )}
                  </For>
                </Show>
              </MenuScroll>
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
                    {language.t("settings.providerModels.add")}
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
  catalog?: "available" | "visible"
  onSelect: () => void
}) {
  const model = input.model ?? useLocal().model
  const names = useProviderNames()
  const location = useWorkspaceLocation()
  const integrations = useIntegrations(() => location().directory)
  const visible = (item: ModelItem) => model.visible({ modelID: item.id, providerID: item.provider.id })
  const inProvider = (item: ModelItem) => !input.provider() || item.provider.id === input.provider()
  const current = () => model.standard?.() ?? model.current()

  const all = createMemo(() => model.list().filter(inProvider))

  const sorted = createMemo(() => {
    // The phone has its own visibility preferences, not those of the connected computer.
    const items = input.catalog === "available" ? all() : all().filter(visible)

    return items.toSorted((a, b) => a.name.localeCompare(b.name))
  })

  return {
    all,
    models: (search: string) => {
      const query = search.trim()

      if (!query) return sorted()

      return sorted().filter((item) => {
        const integration = integrations
          .list()
          .find((entry) => entry.id === (item.provider.integrationID ?? item.provider.id))

        const connection = providerConnectionName(integration, names.label(item.provider.id, item.provider.name))

        return matchesModelSearch(query, [
          item.name,
          item.id,
          item.provider.name,
          names.label(item.provider.id, item.provider.name),
          ...(connection ? [connection] : []),
        ])
      })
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
    variant: (item: ModelItem) => model.variant.current({ providerID: item.provider.id, modelID: item.id }),
  }
}

function createProviderLabels(all: () => ModelItem[]) {
  const names = useProviderNames()
  const location = useWorkspaceLocation()
  const integrations = useIntegrations(() => location().directory)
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

      const name = names.label(provider.id, provider.name)

      return group && managedIDs().has(provider.id) ? consoleProviderName(group, name) : name
    },
    // The workspace badge only disambiguates a managed provider that is also connected directly.
    workspace: (provider: ModelItem["provider"]) => {
      const group = managed()

      if (!group || !managedIDs().has(provider.id) || !direct().has(canonical(provider))) return

      return group.workspace
    },
    // One service can hold several subscriptions. The connection is named only when it tells them apart.
    connection: (provider: { id: string; name: string; integrationID?: string }) =>
      providerConnectionName(
        integrations.list().find((item) => item.id === (provider.integrationID ?? provider.id)),
        names.label(provider.id, provider.name),
      ),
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
  provider: ComponentProps<typeof ProviderModelIcon>["provider"] & { integrationID?: string }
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
      <div
        data-slot="model-dialog-plan"
        class="flex min-h-10 items-center gap-2 px-3 py-2 text-[13px] leading-5 text-v2-text-text-base"
      >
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

function DialogManageProviderConnections() {
  const dialog = useDialog()
  const language = useLanguage()
  const location = useWorkspaceLocation()
  const integrations = useIntegrations(() => location().directory)
  const actions = useProviderAccountActions(() => location().directory)
  const names = useProviderNames()
  const serverSdk = useServerSDK()
  const [providerID, setProviderID] = createSignal<string>()

  const providers = () =>
    integrations
      .list()
      .filter((item) => providerAccounts(item).length > 0 || providerEnvConnections(item).length > 0)

  const provider = () => providers().find((item) => item.id === providerID())
  const providerButtons = new Map<string, HTMLButtonElement>()

  // A custom provider's editable definition comes from the configuration documents, as on the Settings page, so the
  // edit dialog reads them once for the whole manage view instead of per account.
  const configEntries = createExtensionLoad({
    key: () => `${serverSdk.scope}\0${location().directory ?? ""}`,
    task: (_, signal) =>
      serverSdk.api.config.get(
        location().directory ? { location: { directory: location().directory } } : undefined,
        { signal },
      ),
  })

  const entries = () => {
    const view = configEntries.view()

    return view.status === "ready" ? view.value : []
  }

  const back = () => {
    const id = providerID()

    setProviderID(undefined)
    queueMicrotask(() => id && providerButtons.get(id)?.focus({ preventScroll: true }))
  }

  // The Settings page's edit-connection page: the same form over the same credential, pushed as its own dialog.
  const editConnection = async (item: IntegrationInfo, account: ProviderAccount) => {
    const { EditConnectionForm } = await import("@/settings/providers/connection-form")

    // The pushed dialog hears its own close: useDialog() inside it targets this layer, not the manage view's.
    const EditDialog = () => {
      const pushed = useDialog()

      return (
        <Dialog fit>
          <Show
            when={configEntries.view().status === "ready"}
            fallback={
              <div class="flex flex-col items-start gap-3 p-4">
                <Button variant="ghost-muted" icon="chevron-left" onClick={() => pushed.close()}>
                  {names.label(item.id, item.name)}
                </Button>
                <Show
                  when={configEntries.view().status !== "error"}
                  fallback={
                    <Button variant="neutral" onClick={() => configEntries.retry()}>
                      {language.t("common.retry")}
                    </Button>
                  }
                >
                  <div role="status" class="flex items-center gap-2 text-13-regular text-v2-text-text-muted">
                    <Loader class="size-4 shrink-0" />
                    {language.t("common.loading")}
                  </div>
                </Show>
              </div>
            }
          >
            <EditConnectionForm
              directory={location().directory}
              providerID={item.id}
              integrationID={item.id}
              account={account}
              definition={connectionDefinition(item, account)}
              name={names.label(item.id, item.name)}
              onCancel={() => pushed.close()}
              onSaved={() => pushed.close()}
            />
          </Show>
        </Dialog>
      )
    }

    void dialog.push(() => <EditDialog />)
  }

  const editEnvConnection = async (item: IntegrationInfo, env: string) => {
    const { CustomProviderForm } = await import("@/settings/providers/custom-form")

    const EditEnvDialog = () => {
      const pushed = useDialog()

      return (
        <Dialog fit>
          <Show
            when={configEntries.view().status === "ready"}
            fallback={
              <div class="flex flex-col items-start gap-3 p-4">
                <Button variant="ghost-muted" icon="chevron-left" onClick={() => pushed.close()}>
                  {names.label(item.id, item.name)}
                </Button>
                <Show
                  when={configEntries.view().status !== "error"}
                  fallback={
                    <Button variant="neutral" onClick={() => configEntries.retry()}>
                      {language.t("common.retry")}
                    </Button>
                  }
                >
                  <div role="status" class="flex items-center gap-2 text-13-regular text-v2-text-text-muted">
                    <Loader class="size-4 shrink-0" />
                    {language.t("common.loading")}
                  </div>
                </Show>
              </div>
            }
          >
            <Button
              variant="ghost-muted"
              size="normal"
              icon="chevron-left"
              class="settings-provider-back"
              autofocus
              onClick={() => pushed.close()}
            >
              {names.label(item.id, item.name)}
            </Button>
            <div class="settings-section">
              <h3 class="settings-tab-title">{language.t("common.edit")}</h3>
              <CustomProviderForm
                directory={location().directory}
                mode="edit"
                envMode
                defaultEnv={env}
                providerID={item.id}
                integrationID={item.id}
                presetName={names.label(item.id, item.name)}
                definition={customProviderDefinition(entries(), item.id)}
                onCancel={() => pushed.close()}
                onSaved={() => {
                  configEntries.invalidate()
                  pushed.close()
                }}
              />
            </div>
          </Show>
        </Dialog>
      )
    }

    void dialog.push(() => <EditEnvDialog />)
  }

  const removeConnection = (item: IntegrationInfo, account: ProviderAccount, label: string) => {
    const current = () => providerAccounts(integrations.list().find((entry) => entry.id === item.id))

    void dialog.push(() => (
      <DialogConfirmProviderRemoval
        title={language.t("settings.providers.account.remove.title", { account: label })}
        description={language.t(
          current().length === 1
            ? "settings.providers.account.remove.finalDescription"
            : "settings.providers.account.remove.description",
          { provider: names.label(item.id, item.name) },
        )}
        action={language.t("common.delete")}
        // The account list can change while the dialog is open, so whether this is the last one is read on confirm.
        onConfirm={() =>
          void actions.remove({
            integrationID: item.id,
            provider: names.label(item.id, item.name),
            account,
            final: current().length === 1,
          })
        }
      />
    ))
  }

  const connectionDefinition = (item: IntegrationInfo, account: ProviderAccount) => {
    const definition = customProviderDefinition(entries(), item.id)
    const scoped = connectionModels(entries(), account.id, item.id)

    if (!definition || !scoped) return definition

    const settings = { ...definition.settings }
    delete settings.baseURL

    if (scoped.base_url !== undefined) settings.baseURL = scoped.base_url

    return { ...definition, models: scoped.models ?? {}, settings }
  }

  return (
    <Dialog class="command-palette model-dialog provider-connections-dialog" size="picker" fit>
      <div data-slot="model-dialog-head">
        <DialogTitle>{language.t("dialog.model.account.manageProviders")}</DialogTitle>
        <button
          type="button"
          data-slot="dialog-close-button"
          aria-label={language.t("common.close")}
          onClick={() => dialog.close()}
        >
          <Icon name="close" />
        </button>
      </div>
      <DialogBody class="command-palette-body">
        <div
          data-focus-scope
          data-owns-escape=""
          onKeyDown={(event) => {
            if (event.key !== "Escape") return

            // Solid hands this handler an Escape a portalled menu holds focus on, as the picker's back key does; the menu closes on it first.
            if (event.target instanceof Element && event.target.closest('[data-component="menu-v2-content"]')) return
            event.preventDefault()
            event.stopPropagation()

            if (!providerID()) return dialog.close()
            back()
          }}
        >
          <Show
            when={provider()}
            fallback={
              <MenuScroll viewportClass="max-h-80 provider-connections-list">
                <For
                  each={providers().map((item) => item.id)}
                  fallback={<p class="p-3">{language.t("dialog.model.account.emptyProviders")}</p>}
                >
                  {(id) => (
                    <Button
                      variant="ghost"
                      class="provider-connections-row w-full !justify-start"
                      ref={(element: HTMLButtonElement) => providerButtons.set(id, element)}
                      onClick={() => setProviderID(id)}
                    >
                      {names.label(id, providers().find((item) => item.id === id)?.name ?? id)}
                      <Icon name="chevron-right" class="ms-auto rtl:rotate-180" />
                    </Button>
                  )}
                </For>
              </MenuScroll>
            }
          >
            {(item) => {
              const accounts = () => providerAccounts(item())
              const envConnections = () => providerEnvConnections(item())
              const labels = () => providerAccountLabels(accounts())

              return (
                <>
                  <Button
                    variant="ghost"
                    class="provider-connections-row w-full !justify-start"
                    ref={(element: HTMLButtonElement) =>
                      queueMicrotask(() => element.isConnected && element.focus({ preventScroll: true }))
                    }
                    onClick={back}
                  >
                    <Icon name="chevron-left" class="rtl:rotate-180" />
                    {language.t("dialog.model.backToProviders")}
                  </Button>
                  <div class="px-3 py-2 text-v2-text-text-muted">{names.label(item().id, item().name)}</div>
                  <MenuScroll viewportClass="max-h-80 provider-connections-list">
                    <div role="radiogroup" aria-label={names.label(item().id, item().name)}>
                      <For
                        each={accounts()
                          .toSorted((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id))
                          .map((account) => account.id)}
                      >
                        {(id) => {
                          const account = () => accounts().find((entry) => entry.id === id)
                          const label = () => labels().get(id) ?? account()?.label ?? id

                          return (
                            <div class="flex min-h-10 items-center rounded-md pe-1 hover:bg-v2-overlay-simple-overlay-hover focus-within:bg-v2-overlay-simple-overlay-hover has-[[data-expanded]]:bg-v2-overlay-simple-overlay-hover">
                              <label class="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-md ps-3 pe-2">
                                <input
                                  type="radio"
                                  name="provider-connection"
                                  value={id}
                                  checked={accounts()[0]?.id === id}
                                  onChange={(event) => {
                                    const selected = account()

                                    if (!selected) return
                                    const group = event.currentTarget.closest('[role="radiogroup"]')
                                    const integrationID = item().id
                                    void actions
                                      .activate({
                                        integrationID,
                                        provider: names.label(item().id, item().name),
                                        account: selected,
                                      })
                                      .then(() => {
                                        const active = providerAccounts(
                                          integrations.list().find((entry) => entry.id === integrationID),
                                        )[0]?.id

                                        group?.querySelectorAll("input").forEach((input) => {
                                          input.checked = input.value === active
                                        })
                                      })
                                  }}
                                />
                                <span class="min-w-0 flex-1 truncate">{label()}</span>
                              </label>
                              {/* Outside the label, so the dots never pick the connection. */}
                              <Menu gutter={6} modal={false} placement="bottom-end">
                                <Menu.Trigger
                                  as={IconButton}
                                  variant="ghost-muted"
                                  size="large"
                                  icon={<Icon name="outline-dots" />}
                                  aria-label={language.t("dialog.provider.accounts.options", { account: label() })}
                                />
                                <Menu.Portal>
                                  <Menu.Content data-owns-escape="">
                                    <Menu.Item
                                      onSelect={() => {
                                        const current = account()

                                        if (current) void editConnection(item(), current)
                                      }}
                                    >
                                      {language.t("common.edit")}
                                    </Menu.Item>
                                    <Menu.Item
                                      onSelect={() => {
                                        const current = account()

                                        if (current) removeConnection(item(), current, label())
                                      }}
                                    >
                                      {language.t("common.delete")}
                                    </Menu.Item>
                                  </Menu.Content>
                                </Menu.Portal>
                              </Menu>
                            </div>
                          )
                        }}
                      </For>
                      <For each={envConnections()}>
                        {(env) => (
                          <div class="flex min-h-10 items-center rounded-md pe-1 hover:bg-v2-overlay-simple-overlay-hover focus-within:bg-v2-overlay-simple-overlay-hover">
                            <label class="flex min-w-0 flex-1 items-center gap-3 rounded-md ps-3 pe-2">
                              <input
                                type="radio"
                                name="provider-connection"
                                value={`env:${env.name}`}
                                checked={accounts().length === 0}
                                disabled
                              />
                              <span class="min-w-0 flex-1 truncate">
                                {language.t("settings.providers.connections.envItem", { name: env.name })}
                              </span>
                            </label>
                            <Button
                              variant="ghost-muted"
                              size="normal"
                              onClick={() => void editEnvConnection(item(), env.name)}
                            >
                              {language.t("common.edit")}
                            </Button>
                          </div>
                        )}
                      </For>
                    </div>
                  </MenuScroll>
                  <p class="px-3 py-2 text-v2-text-text-faint">{language.t("dialog.model.account.global")}</p>
                </>
              )
            }}
          </Show>
        </div>
      </DialogBody>
    </Dialog>
  )
}

export function DialogSelectModel(props: { provider?: string; model?: ModelState; selectVariant?: boolean }) {
  const dialog = useDialog()
  const language = useLanguage()
  const names = useProviderNames()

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
      .map(
        (group): ProviderRow => ({
          type: "provider",
          id: group.category,
          provider: group.items[0].provider,
          name: labels.name(group.items[0].provider),
          count: group.items.length,
          providerIDs: [group.category],
        }),
      )

    if (managed && workspaceGroups.length > 0) {
      direct.push({
        type: "provider",
        id: CONSOLE_GROUP_KEY,
        provider: managed.root,
        name: names.label(managed.root.id, language.t("provider.connect.opencode.name")),
        workspace: managed.workspace,
        count: workspaceGroups.reduce((count, group) => count + group.items.length, 0),
        providerIDs: [...workspaceIDs],
      })
    }

    return direct.sort(
      (a, b) => providerRank(a.provider.id) - providerRank(b.provider.id) || a.name.localeCompare(b.name),
    )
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
          selectVariant={props.selectVariant}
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
  selectVariant?: boolean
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
  const names = useProviderNames()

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
  let list: SearchListHandle<PickerRow> | undefined
  let scroller: HTMLDivElement | undefined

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

        return row?.item === item && row.section === sectionKey && row.list === list && row.workspace === workspace
          ? row
          : { type: "model", id: modelKey(item), item, section: sectionKey, list, workspace }
      }),
    )
  }, [])

  const setSearch = (value: string) => {
    props.send({ type: "search.changed", query: value })
  }

  const select = (item: ModelItem) =>
    controller.select(item, controller.variant(item) ?? defaultThinkingVariant(Object.keys(item.variants ?? {})))

  const navigate = (event: { type: "provider.opened"; providerID: string } | { type: "list.back" }) => {
    batch(() => {
      list?.setActive(undefined)
      props.send(event)
    })
    viewportEl?.scrollTo({ top: 0 })
  }

  const connect = async () => {
    const add = await import("@/settings/providers/add-provider")

    // The same add flow as Settings: presets, or the complete custom form. Finishing or cancelling it lands back here.
    void dialog.push(() => (
      <add.DialogAddProvider
        directory={location().directory}
        onConnected={(providerID) => selectFirstModelForProvider(props.model, providerID)}
      />
    ))
  }

  const manageConnections = () => void dialog.push(() => <DialogManageProviderConnections />)

  // Add account signs in to another OpenCode account; Manage accounts opens OpenCode's accounts.
  const connectOpenCode = async (accounts: boolean) => {
    const { DialogConnectProvider, useProviderConnectController } = await import("@/providers/connect/dialog")
    const controller = useProviderConnectController()
    controller.select(CONSOLE_INTEGRATION)
    void dialog.push(() => (
      <DialogConnectProvider
        directory={location().directory}
        controller={controller}
        accounts={accounts}
        selection={props.model}
      />
    ))
  }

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

  const onListScroll = () => applyHeaders(readHeaders())

  // Searching or collapsing a section can move the headers without scrolling.
  createEffect(
    on([rows, () => Object.values(collapsed)], () => {
      headerMetrics = undefined
      const frame = requestAnimationFrame(fadeHeaders)
      onCleanup(() => cancelAnimationFrame(frame))
    }),
  )

  // A pushed provider form owns focus until it closes, even while the picker stays mounted underneath.
  const layer = useDialogLayer()
  const active = () => !layer || dialog.active?.attempt === layer.attempt

  // While the picker is on top, a click in the rows or scroll area keeps focus in the search field.
  // Tab still reaches the search row's buttons and the Back button.
  const field = () => scroller?.querySelector<HTMLInputElement>('[data-slot="text-input-v2-input"]') ?? undefined

  const searchButton = (target: EventTarget | null) =>
    target instanceof Element && !!scroller?.contains(target.closest('[data-slot="text-input-v2-trailing"]'))

  const headerTrigger = (target: EventTarget | null): target is HTMLElement =>
    target instanceof HTMLElement &&
    target.matches(
      '[data-slot="model-dialog-account"], [data-slot="go-meter-trigger"], button[data-slot="model-dialog-header-line"], [data-slot="model-dialog-section-toggle"], [data-slot="model-dialog-back"], [data-slot="model-dialog-connect"], [data-slot="model-dialog-manage-connections"], [data-slot="model-dialog-setting-variant"], [data-slot="dialog-close-button"]',
    )

  const inDialog = (target: EventTarget | null) =>
    target instanceof Node && !!scroller?.closest('[data-slot="dialog-container"]')?.contains(target)

  createEventListener(
    document,
    "mousedown",
    (event: MouseEvent) => {
      if (active() && inDialog(event.target) && event.target !== field()) event.preventDefault()
    },
    { capture: true },
  )

  createEventListener(document, "focusin", (event: FocusEvent) => {
    const target = event.target

    if (!active() || !inDialog(target)) return

    // The header's controls keep focus they got from the keyboard. Closing a menu after a
    // click returns focus to the trigger without the ring, and Kobalte focuses it once more right after, so the field
    // takes focus back once both have run.
    if (headerTrigger(target)) {
      if (!target.matches(":focus-visible"))
        queueMicrotask(() => {
          if (active() && document.activeElement === target) field()?.focus({ preventScroll: true })
        })

      return
    }

    if (target !== field() && !searchButton(target)) field()?.focus({ preventScroll: true })
  })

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
    onBackKey(event)

    if (event.defaultPrevented || event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return

    if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Home" || event.key === "End") {
      props.send({ type: "search.navigated" })

      return
    }

    // While searching, the forward arrow edits the query until the arrows have moved through the results.
    const forward = language.direction() === "rtl" ? "ArrowLeft" : "ArrowRight"

    if (event.key !== forward || !active) return

    if (active.type !== "provider") return
    event.preventDefault()
    navigate({ type: "provider.opened", providerID: active.id })
  }

  const ProviderOption = (row: { provider: ProviderRow; attrs: SearchListRow }) => {
    const selected = () => row.provider.providerIDs.some((id) => id === currentProvider())

    return (
      <button type="button" {...row.attrs} tabIndex={-1} aria-current={selected() ? "true" : undefined}>
        <ProviderModelIcon provider={row.provider.provider} class="shrink-0" />
        <span data-slot="model-dialog-name">
          <bdi class="min-w-0 truncate">{row.provider.name}</bdi>
          <Show when={labels.connection(row.provider.provider)}>
            {(connection) => <span class="min-w-0 shrink-[999] truncate text-v2-text-text-faint">{connection()}</span>}
          </Show>
          <Show when={row.provider.workspace}>{(workspace) => <Badge class="shrink-0">{workspace()}</Badge>}</Show>
        </span>
        <span data-slot="model-dialog-provider-count" class="shrink-0 text-v2-text-text-muted tabular-nums">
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
    const budget = createMemo(() => usage(item()))

    return (
      <div
        {...row.attrs}
        // The highlight moves with the arrow keys while the search field keeps focus, so Tab skips the rows and reaches
        // the controls among them, such as the OpenCode account menu.
        tabIndex={-1}
        data-option-key={row.model.id}
        aria-current={selected() ? "true" : undefined}
      >
        <span data-slot="model-dialog-name">
          <span class="min-w-0 truncate">
            <SearchHighlight text={item().name} />
          </span>
          <Show when={searching()}>
            <bdi class="min-w-0 shrink-[999] truncate text-v2-text-text-faint">
              {labels.connection(item().provider)
                ? `${labels.name(item().provider)} · ${labels.connection(item().provider)}`
                : labels.name(item().provider)}
            </bdi>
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
        <span data-slot="model-dialog-check">
          <Show when={selected()}>
            <Icon name="check" />
          </Show>
        </span>
        <Show when={budget()}>
          {(value) => (
            <span data-slot="model-dialog-variant">
              <ModelUsageTag usage={value()} />
            </span>
          )}
        </Show>
        <Show when={props.selectVariant && Object.keys(item().variants ?? {}).some((value) => value !== "none")}>
          <Menu>
            <Menu.Trigger
              as={Button}
              variant="ghost-muted"
              size="normal"
              data-slot="model-dialog-setting-variant"
              aria-label={`${item().name} ${language.t("settings.providers.custom.models.thinking.label")}`}
              onClick={(event: MouseEvent) => event.stopPropagation()}
            >
              {(() => {
                const value = controller.variant(item()) ?? defaultThinkingVariant(Object.keys(item().variants ?? {}))
                const key = value && thinkingLevelLabelKey(value)

                return key ? language.t(key) : value
              })()}
              <Icon name="chevron-right" />
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Content>
                <For each={Object.keys(item().variants ?? {})}>
                  {(value) => {
                    const key = thinkingLevelLabelKey(value)

                    return (
                      <Menu.Item onSelect={() => controller.select(item(), value)}>
                        {key ? language.t(key) : value === "thinking" ? language.t("model.thinking.on") : value}
                      </Menu.Item>
                    )
                  }}
                </For>
              </Menu.Content>
            </Menu.Portal>
          </Menu>
        </Show>
      </div>
    )
  }

  return (
    <Dialog class="command-palette model-dialog" size="picker" fit>
      <div data-slot="model-dialog-head">
        <DialogTitle>{language.t("dialog.model.select.title")}</DialogTitle>
        <button
          type="button"
          data-slot="dialog-close-button"
          aria-label={language.t("common.close")}
          onClick={() => dialog.close()}
        >
          <Icon name="close" />
        </button>
      </div>
      <DialogBody class="command-palette-body">
        {/* Escape leaves the provider's model list before closing the dialog. */}
        <div
          class="contents"
          data-model-picker-view={view().type}
          data-owns-escape={view().type === "models" ? "" : undefined}
          onKeyDown={onBackKey}
          ref={(element) => (scroller = element)}
        >
          <SearchList
            ref={(handle) => (list = handle)}
            topFade={false}
            onScroll={onListScroll}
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
                <Show when={view().type === "models" || view().type === "search"}>
                  <For
                    each={props.providers().filter((provider) => {
                      const current = view()

                      if (current.type === "models") {
                        if (provider.id === CONSOLE_GROUP_KEY && accounts().length > 1) return false

                        return current.providerID === provider.id
                      }

                      return (
                        current.type === "search" &&
                        rows().some((row) => provider.providerIDs.includes(row.item.provider.id))
                      )
                    })}
                  >
                    {(provider) => {
                      const integrationID = () =>
                        provider.id === CONSOLE_GROUP_KEY
                          ? CONSOLE_INTEGRATION
                          : (provider.provider.integrationID ?? provider.provider.id)

                      const connections = () =>
                        providerAccounts(integrations.list().find((item) => item.id === integrationID()))

                      return (
                        <Show when={connections().length > 1}>
                          <div class="flex items-center gap-2 px-3 py-1 text-v2-text-text-muted">
                            <span>{provider.name}</span>
                            <ProviderAccountMenu
                              provider={provider.name}
                              accounts={connections()}
                              onActivate={(account) =>
                                void accountActions.activate({
                                  integrationID: integrationID(),
                                  provider: provider.name,
                                  account,
                                })
                              }
                            />
                          </div>
                        </Show>
                      )
                    }}
                  </For>
                </Show>
              </>
            )}
            items={view().type === "providers" ? props.providers() : rows()}
            key={(row) => `${row.type}:${row.id}`}
            section={(row) => (row.type === "model" ? row.section : "")}
            collapsed={(section) => !expanded(section)}
            header={(row) =>
              row.type === "model" && row.section ? (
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
                                provider: names.label("opencode", language.t("provider.connect.opencode.name")),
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
                            classList={{
                              "-rotate-90": !expanded(row.section),
                              "rtl:rotate-90": !expanded(row.section),
                            }}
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
                      <Show when={!row.list && row.workspace !== "lead" && labels.connection(row.item.provider)}>
                        {(connection) => (
                          <span class="min-w-0 shrink-[999] truncate text-v2-text-text-faint">{connection()}</span>
                        )}
                      </Show>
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
              ) : undefined
            }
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
                  <Match when={provider()}>{(option) => <ProviderOption provider={option()} attrs={attrs} />}</Match>
                  <Match when={model()}>{(option) => <ModelOption model={option()} attrs={attrs} />}</Match>
                </Switch>
              )
            }}
          </SearchList>
          <Show when={view().type === "providers" || view().type === "search"}>
            <div data-slot="model-dialog-connect-wrap" class="shrink-0">
              <Button
                variant="ghost-muted"
                data-slot="model-dialog-connect"
                class="w-full !justify-start"
                icon="plus"
                onClick={connect}
              >
                {language.t("settings.providerModels.add")}
              </Button>
              <Button
                variant="ghost-muted"
                data-slot="model-dialog-manage-connections"
                class="w-full !justify-start"
                onClick={manageConnections}
              >
                {language.t("dialog.model.account.manageProviders")}
              </Button>
            </div>
          </Show>
          <div data-slot="model-dialog-keys">
            <span>{language.t("dialog.model.keys.navigate")}</span>
            <span>{language.t("dialog.model.keys.select")}</span>
            <span>{language.t("dialog.model.keys.close")}</span>
          </div>
        </div>
        <Show when={chatgptPlan()}>
          <ChatgptPlanFooter />
        </Show>
      </DialogBody>
    </Dialog>
  )
}
