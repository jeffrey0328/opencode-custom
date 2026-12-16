import { Button } from "@opencode/ui/button"
import { Badge } from "@opencode/ui/badge"
import { useDialog } from "@opencode/ui/context/dialog"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitleGroup } from "@opencode/ui/dialog"
import { Icon } from "@opencode/ui/icon"
import { IconButton } from "@opencode/ui/icon-button"
import { Loader } from "@opencode/ui/loader"
import { Menu } from "@opencode/ui/menu"
import { useProviderNames } from "@/providers/names"
import { OpenCodeLogo } from "@/providers/opencode-logo"
import { showToast } from "@/shell/notifications/toast"
import { popularProviders, useProviders } from "@/providers/catalog/providers"
import { consoleProviderGroup, consoleProviderName } from "@/providers/catalog/console"
import { useIntegrations } from "@/providers/catalog/integrations"
import {
  createEffect,
  createMemo,
  createSignal,
  on,
  onCleanup,
  untrack,
  type Component,
  For,
  type JSX,
  Show,
} from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { ServerProvider } from "@/runtime/server/current"
import { formatServerError } from "@/runtime/server/errors"
import { CONSOLE_INTEGRATION } from "@/providers/connect/dialog-machine"
import { DialogConnectProvider, useProviderConnectController } from "@/providers/connect/dialog"
import { connectMethods } from "@/providers/connect/machine"
import { ProviderModelIcon } from "@/providers/models/provider-group"
import { useModels } from "@/providers/models/models"
import { SettingsList } from "@/settings/list"
import { createExtensionLoad } from "@/settings/extension-load"
import {
  activeProviderAccount,
  providerAccountLabels,
  providerAccounts,
  providerConnectionName,
  type ProviderAccount,
} from "./accounts"
import { AccountNameInput } from "./account-name"
import { PresetList } from "./add-provider"
import { PresetProviderForm } from "./preset-form"
import { useProviderAccountActions } from "./account-actions"
import { customProviderDefinition, customProviderIDs, projectProviderIDs } from "./custom"
import { CustomProviderForm, DialogCustomProvider } from "./custom-form"
import { ModelLibrary } from "./model-library"
import { ConnectionForm, EditConnectionForm } from "./connection-form"
import { connectionModels, modelList } from "./model-parameters"
import {
  availableProviders,
  connectedProviders,
  createSettingsProvidersState,
  providerAccountView,
  transitionSettingsProviders,
  type SettingsProvidersEffect,
  type SettingsProvidersEvent,
} from "./machine"
import "@/settings/settings.css"

type ProviderSource = "env" | "api" | "account" | "config" | "custom"

type ProviderItem = ReturnType<ReturnType<typeof useProviders>["connected"]>[number]

type CombinedPage =
  | { type: "list" }
  | { type: "add"; tab: "preset" | "custom"; preset?: string }
  | { type: "provider"; id: string }
  | { type: "connection"; provider: ProviderItem }
  | { type: "edit-connection"; provider: ProviderItem; account: ProviderAccount }

const PROVIDER_NOTES = [
  { match: (id: string) => id === "opencode-go", key: "dialog.provider.opencodeGo.tagline" },
  { match: (id: string) => id === "anthropic", key: "dialog.provider.anthropic.note" },
  { match: (id: string) => id === "claude-agent", key: "dialog.provider.claudeAgent.note" },
  { match: (id: string) => id.startsWith("github-copilot"), key: "dialog.provider.copilot.note" },
  { match: (id: string) => id === "openai", key: "dialog.provider.openai.note" },
  { match: (id: string) => id === "google", key: "dialog.provider.google.note" },
  { match: (id: string) => id === "openrouter", key: "dialog.provider.openrouter.note" },
  { match: (id: string) => id === "vercel", key: "dialog.provider.vercel.note" },
] as const

export const SettingsProviders: Component<{
  directory: string | undefined
  onSelectProvider?: (providerID: string) => void
  headerAction?: JSX.Element
  combined?: boolean
}> = (props) => {
  const dialog = useDialog()
  const language = useLanguage()
  const serverSdk = useServerSDK()
  const names = useProviderNames()
  const providers = useProviders(() => props.directory)
  const integrations = useIntegrations(() => props.directory)
  const providerConnect = useProviderConnectController()
  const accountActions = useProviderAccountActions(() => props.directory)
  const models = useModels()

  const [combinedPage, setCombinedPage] = createSignal<CombinedPage>({ type: "list" })
  const [pendingProvider, setPendingProvider] = createSignal<string>()

  const [consoleExpanded, setConsoleExpanded] = createSignal(false)
  const [presetFilter, setPresetFilter] = createSignal("")
  const [pageState, setPageState] = createSignal(createSettingsProvidersState<ProviderItem>())
  const accountView = createMemo(() => providerAccountView(pageState()))

  // The configuration documents decide which providers this page may edit, so a patch the server applied is read again.
  const configEntries = createExtensionLoad({
    key: () => `${serverSdk.scope}\0${props.directory ?? ""}`,
    task: (_, signal) =>
      serverSdk.api.config.get(props.directory ? { location: { directory: props.directory } } : undefined, { signal }),
  })

  onCleanup(serverSdk.event.on("config.updated", () => configEntries.invalidate()))

  const entries = createMemo(() => {
    const current = configEntries.view()

    return current.status === "ready" ? current.value : []
  })

  const customIDs = createMemo(() => customProviderIDs(entries()))
  const projectIDs = createMemo(() => projectProviderIDs(entries()))
  const isCustom = (item: ProviderItem) => customIDs().includes(item.id)
  const isProject = (item: ProviderItem) => projectIDs().includes(item.id)

  const dispatch = (event: SettingsProvidersEvent<ProviderItem>) => {
    const result = transitionSettingsProviders(untrack(pageState), event)
    setPageState(result.state)
    result.effects.forEach(
      (effect) => void Promise.try(() => run(effect)).catch((cause: unknown) => console.error(cause)),
    )
  }

  // Results that arrive after Settings closes still report through a toast, as the user asked for the change.
  const run = (effect: SettingsProvidersEffect) => {
    if (effect.type === "dialog.open") {
      providerConnect.select(effect.provider)
      void (props.combined ? dialog.push : dialog.show)(
        () => (
          <ServerProvider conn={serverSdk.server}>
            <DialogConnectProvider
              directory={props.directory}
              defaultLocation={props.directory === undefined}
              controller={providerConnect}
              onConnected={(providerID) => dispatch({ type: "provider.reconnected", providerID })}
            />
          </ServerProvider>
        ),
        () => dispatch({ type: "dialog.closed", attempt: effect.attempt }),
      )

      return
    }

    if (effect.type === "catalog.refresh") {
      void accountActions
        .refresh()
        .catch(() => undefined)
        .finally(() => dispatch({ type: "dialog.refresh.settled", attempt: effect.attempt }))

      return
    }

    // The actions toast their own request failures; anything else they throw still settles the menus.
    if (effect.type === "account.activate.run" || effect.type === "account.remove.run") {
      const input = { integrationID: effect.integrationID, provider: effect.providerName, account: effect.account }
      void Promise.try(() =>
        effect.type === "account.activate.run"
          ? accountActions.activate(input)
          : accountActions.remove({ ...input, final: effect.final }),
      )
        .catch((error) =>
          showToast({ title: language.t("common.requestFailed"), description: formatServerError(error, language.t) }),
        )
        .finally(() => {
          configEntries.invalidate()
          const page = combinedPage()

          if (
            props.combined &&
            effect.type === "account.remove.run" &&
            effect.final &&
            page.type === "provider" &&
            !providerAccounts(integrations.list().find((item) => item.id === effect.integrationID)).some(
              (account) => account.id === effect.account.id,
            )
          )
            setCombinedPage({ type: "list" })
          dispatch({ type: "account.settled", attempt: effect.attempt })
        })

      return
    }

    if (effect.type === "disconnect.run") {
      void serverSdk.api.integration
        .get({
          integrationID: effect.integrationID,
          location: props.directory ? { directory: props.directory } : undefined,
        })
        .then(async (integration) => {
          const credentials = integration.data?.connections.filter((item) => item.type === "credential") ?? []

          if (credentials.length === 0) {
            dispatch({ type: "disconnect.failed", attempt: effect.attempt, reason: { kind: "no-credentials" } })

            return
          }

          await Promise.all(
            credentials.map((credential) => serverSdk.api.credential.remove({ credentialID: credential.id })),
          )
          dispatch({ type: "disconnect.succeeded", attempt: effect.attempt })
        })
        .catch((error) =>
          dispatch({ type: "disconnect.failed", attempt: effect.attempt, reason: { kind: "request", error } }),
        )

      return
    }

    if (effect.type === "custom.delete.run") {
      const location = props.directory ? { directory: props.directory } : undefined

      // A provider declared only in configuration loses its integration together with its entry, so its credentials
      // are read while it still exists. The configuration then drops the provider, and the credentials go last.
      void Promise.try(async () => {
        const integration = await serverSdk.api.integration.get({ integrationID: effect.integrationID, location })
        const credentials = integration.data?.connections.filter((item) => item.type === "credential") ?? []

        await serverSdk.api.experimental.config.update({ providers: { [effect.providerID]: null } })
        names.save(effect.providerID, "")
        await Promise.all(
          credentials.map((credential) => serverSdk.api.credential.remove({ credentialID: credential.id })),
        )
        dispatch({ type: "custom.delete.succeeded", attempt: effect.attempt })
      }).catch((error) =>
        dispatch({ type: "custom.delete.failed", attempt: effect.attempt, reason: { kind: "request", error } }),
      )

      return
    }

    if (effect.type === "catalog.reload") {
      void accountActions.refresh().catch(() => undefined)

      return
    }

    if (effect.type === "toast.deleted") {
      showToast({
        variant: "success",
        icon: "circle-check",
        title: language.t("settings.providers.custom.toast.deleted.title", { provider: effect.providerName }),
        description: language.t("settings.providers.custom.toast.deleted.description"),
      })

      return
    }

    if (effect.type === "toast.delete-failed") {
      showToast({
        title: language.t("common.requestFailed"),
        description: formatServerError(effect.reason.error, language.t),
      })

      return
    }

    if (effect.type === "toast.disconnected") {
      showToast({
        variant: "success",
        icon: "circle-check",
        title: language.t("provider.disconnect.toast.disconnected.title", { provider: effect.providerName }),
        description: language.t("provider.disconnect.toast.disconnected.description", {
          provider: effect.providerName,
        }),
      })

      return
    }

    showToast({
      title: language.t("common.requestFailed"),
      description:
        effect.reason.kind === "no-credentials"
          ? language.t("provider.disconnect.toast.noCredentials.description", { provider: effect.providerName })
          : language.tDynamic(
              "provider.disconnect.toast.failed.description",
              formatServerError(effect.reason.error, language.t),
              { provider: effect.providerName },
            ),
    })
  }

  // Console-managed providers (`opencode-go`, `console-*`) connect through the `opencode`
  // integration, so the lookup must follow `integrationID` rather than the provider id.
  const integration = (item: ProviderItem) => {
    const id = item.integrationID ?? item.id

    return integrations.list().find((entry) => entry.id === id)
  }

  const currentDefinition = (item: ProviderItem, account = activeProviderAccount(integration(item))) => {
    const definition = customProviderDefinition(entries(), item.id)
    const scoped = connectionModels(entries(), account?.id, item.id)

    if (!definition || !scoped) return definition

    const settings = { ...definition.settings }
    delete settings.baseURL

    if (scoped.base_url !== undefined) settings.baseURL = scoped.base_url

    return {
      ...definition,
      models: scoped.models ?? {},
      settings,
    }
  }

  // The muted line the list shows under a service: how its active connection is authorized, when it has one.
  const authStatus = (item: ProviderItem): string | undefined => {
    const account = activeProviderAccount(integration(item))

    if (!account) return

    return account.method === "key" ? "settings.providers.connection.auth.key" : "settings.providers.status.signedIn"
  }

  // The list stays as it was while the dialog connects, so a new sign-in that briefly drops the
  // Console workspace providers from the catalog can't flash rows behind the dialog.
  const connect = (provider?: string) => dispatch({ type: "dialog.opened", provider, catalog: untrack(available) })

  const liveAvailable = createMemo(() => {
    const connected = providers.connected()
    const managedConsole = consoleProviderGroup(connected)

    const consoleConnected = integrations
      .list()
      .find((item) => item.id === CONSOLE_INTEGRATION)
      ?.connections.some((connection) => connection.type === "credential" || connection.type === "env")

    return connected
      .filter(
        (provider) =>
          provider.id !== "opencode" ||
          managedConsole !== undefined ||
          consoleConnected ||
          (props.combined &&
            (models.listed().some((model) => model.provider.id === provider.id) ||
              Object.keys(modelList(entries()).opencode ?? {}).length > 0)) ||
          Object.values(provider.models).some((model) => model.cost.input > 0),
      )
      .toSorted((a, b) => Number(b.id === "opencode-go") - Number(a.id === "opencode-go"))
  })

  const available = createMemo(() => availableProviders(pageState(), liveAvailable()))

  // Tells the machine which providers the server catalog lists, so a confirmed removal stops hiding a
  // provider once the server drops it and shows it again if it is later reconnected.
  createEffect(
    on(
      () => available().map((item) => item.id),
      (providerIDs) => dispatch({ type: "catalog.synced", providerIDs }),
    ),
  )

  const connected = createMemo(() => connectedProviders(pageState(), available()))

  const selectedProvider = createMemo(() => {
    const page = combinedPage()

    return page.type === "provider" ? connected().find((item) => item.id === page.id) : undefined
  })

  createEffect(() => {
    if (selectedProvider()) setPendingProvider(undefined)
  })

  const consoleGroup = createMemo(() => consoleProviderGroup(available()))

  const displayed = createMemo(() => {
    const group = consoleGroup()

    if (!group) return connected()
    const grouped = new Set(group.providers.filter((item) => item.id !== group.root.id).map((item) => item.id))

    return connected().filter((item) => !grouped.has(item.id))
  })

  const popular = createMemo(() => {
    const connectedIDs = new Set(connected().map((p) => p.id))
    // The Console account (integration `opencode`) shares its id with the Zen provider. A stored API
    // key, including one imported from a v1 auth.json, makes Zen "connected" without any account, so
    // the Popular list keeps the sign-in row until the active credential is an OAuth grant. Until the
    // integration list arrives the row is still the models.dev Zen provider, so dedupe it as before.
    // OpenCode Go connects through OpenCode, so it's only listed for people who already saved a Go key.
    const account = integrations.list().find((entry) => entry.id === CONSOLE_INTEGRATION)
    const go = integrations.list().find((entry) => entry.id === "opencode-go")

    const items = providers
      .popular()
      .filter((p) => p.id !== "opencode-go" || !!go?.connections.some((connection) => connection.type === "credential"))
      .filter((p) => {
        if (p.id !== CONSOLE_INTEGRATION || !account) return !connectedIDs.has(p.id)

        return account.connections.find((connection) => connection.type === "credential")?.method !== "oauth"
      })
      .slice()

    items.sort((a, b) => popularProviders.indexOf(a.id) - popularProviders.indexOf(b.id))

    return items
  })

  // Connection state comes from the integration list like the TUI: credential
  // connections mean an API key or an account login, env connections mean detected
  // environment variables, and a connectionless integration is config-provided.
  const source = (item: ProviderItem): ProviderSource | undefined => {
    const current = integration(item)
    const credential = current?.connections.find((connection) => connection.type === "credential")

    if (credential) return credential.method === "key" ? "api" : "account"

    if (current?.connections.some((connection) => connection.type === "env")) return "env"

    if (current) return "config"

    if (!("source" in item)) return
    const value = item.source

    if (value === "env" || value === "api" || value === "config" || value === "custom") return value

    return
  }

  const type = (item: ProviderItem) => {
    if (isCustom(item)) return language.t("settings.providers.tag.custom")

    const current = source(item)

    if (current === "env") return language.t("settings.providers.tag.environment")

    if (current === "api") return language.t("provider.connect.method.apiKey")

    if (current === "account") return language.t("settings.providers.tag.account")

    if (current === "config") return language.t("settings.providers.tag.config")

    if (current === "custom") return language.t("settings.providers.tag.custom")

    return language.t("settings.providers.tag.other")
  }

  const canDisconnect = (item: ProviderItem) => {
    const current = integration(item)

    if (current) return current.connections.some((connection) => connection.type === "credential")
    const currentSource = source(item)

    return currentSource !== "env" && currentSource !== "config"
  }

  const canManageAccounts = (item: ProviderItem) => providerAccounts(integration(item)).length > 0

  const note = (id: string) => PROVIDER_NOTES.find((item) => item.match(id))?.key

  // The models a custom provider declares, listed under its name.
  const customModels = (item: ProviderItem) =>
    Object.keys(customProviderDefinition(entries(), item.id)?.models ?? {}).join(", ")

  const projectHint = (item: ProviderItem) =>
    isProject(item) ? language.t("settings.providers.custom.project.tooltip") : undefined

  const disconnect = (item: ProviderItem, name: string) => {
    const group = consoleGroup()?.root.id === item.id ? consoleGroup() : undefined

    void dialog.push(() => (
      <DialogConfirmProviderRemoval
        title={language.t("settings.providers.disconnect.title", { provider: name })}
        description={
          group && group.providers.length > 1
            ? language.plural("settings.providers.disconnect.consoleDescription", group.providers.length, {
                count: group.providers.length,
                workspace: group.workspace,
              })
            : language.t("settings.providers.disconnect.description")
        }
        action={language.t("common.disconnect")}
        onConfirm={() =>
          dispatch({
            type: "disconnect.requested",
            providerIDs: group ? group.providers.map((provider) => provider.id) : [item.id],
            integrationID: item.integrationID ?? item.id,
            providerName: name,
          })
        }
      />
    ))
  }

  const activate = (provider: ProviderItem, providerName: string, account: ProviderAccount) =>
    dispatch({
      type: "account.activate.requested",
      integrationID: provider.integrationID ?? provider.id,
      providerName,
      account,
      activeCredentialID: activeProviderAccount(integration(provider))?.id,
      catalog: untrack(available),
    })

  const remove = (provider: ProviderItem, providerName: string, account: ProviderAccount, label = account.label) =>
    void dialog.push(() => (
      <DialogConfirmProviderRemoval
        title={language.t("settings.providers.account.remove.title", { account: label })}
        description={language.t(
          providerAccounts(integration(provider)).length === 1
            ? "settings.providers.account.remove.finalDescription"
            : "settings.providers.account.remove.description",
          { provider: providerName },
        )}
        action={language.t(props.combined ? "common.delete" : "dialog.provider.accounts.remove")}
        // The account list can change while the dialog is open, so whether this is the last one is read on confirm.
        onConfirm={() =>
          dispatch({
            type: "account.remove.requested",
            integrationID: provider.integrationID ?? provider.id,
            providerName,
            account,
            final: providerAccounts(integration(provider)).length === 1,
            catalog: untrack(available),
          })
        }
      />
    ))

  const addCustom = () => void dialog.push(() => <DialogCustomProvider directory={props.directory} mode="add" />)

  const editCustom = (provider: ProviderItem) =>
    void dialog.push(() => (
      <ServerProvider conn={serverSdk.server}>
        <DialogCustomProvider
          directory={props.directory}
          mode="edit"
          providerID={provider.id}
          definition={currentDefinition(provider)}
        />
      </ServerProvider>
    ))

  const deleteCustom = (provider: ProviderItem, name: string) =>
    void dialog.push(() => (
      <DialogConfirmProviderRemoval
        title={language.t("settings.providers.custom.delete.title", { provider: name })}
        description={language.t("settings.providers.custom.delete.description")}
        action={language.t("settings.providers.custom.delete")}
        onConfirm={() => {
          models.forget(provider.id)
          dispatch({
            type: "custom.delete.requested",
            providerID: provider.id,
            integrationID: provider.integrationID ?? provider.id,
            providerName: name,
          })
        }}
      />
    ))

  function CustomProviderMenu(menuProps: { provider: ProviderItem; name: string }) {
    return (
      <Menu placement="bottom-end" gutter={6}>
        <Menu.Trigger
          as={IconButton}
          variant="ghost-muted"
          size="large"
          icon={<Icon name="settings-gear" />}
          aria-label={language.t("settings.providers.custom.actions", { provider: menuProps.name })}
        />
        <Menu.Portal>
          <Menu.Content>
            <Menu.Item onSelect={() => editCustom(menuProps.provider)}>
              <Icon name="edit" class="shrink-0" />
              {language.t("settings.providers.custom.edit")}
            </Menu.Item>
            <Menu.Item onSelect={() => deleteCustom(menuProps.provider, menuProps.name)}>
              <Icon name="trash" class="shrink-0" />
              {language.t("settings.providers.custom.delete")}
            </Menu.Item>
          </Menu.Content>
        </Menu.Portal>
      </Menu>
    )
  }

  function RowControls(rowProps: { provider: ProviderItem }) {
    return (
      <Show
        when={canManageAccounts(rowProps.provider)}
        fallback={
          <Show
            when={canDisconnect(rowProps.provider)}
            fallback={
              // A custom provider without a key is connected by its configuration entry, not by the environment.
              <Show when={!isCustom(rowProps.provider)}>
                <span class="settings-provider-env-hint">
                  {language.t("settings.providers.connected.environmentDescription")}
                </span>
              </Show>
            }
          >
            <Button
              size="normal"
              variant="ghost-muted"
              onClick={() => disconnect(rowProps.provider, names.label(rowProps.provider.id, rowProps.provider.name))}
            >
              {language.t("common.disconnect")}
            </Button>
          </Show>
        }
      >
        <Show when={activeProviderAccount(integration(rowProps.provider))?.status}>
          {(status) => (
            <Button
              size="normal"
              variant="ghost-muted"
              class="text-[var(--v2-state-fg-warning)]"
              title={status().message}
              onClick={() => connect(rowProps.provider.id)}
            >
              {language.t("dialog.provider.needsSignIn")}
            </Button>
          )}
        </Show>
        <AccountMenu provider={rowProps.provider} name={names.label(rowProps.provider.id, rowProps.provider.name)} />
      </Show>
    )
  }

  function AccountMenu(menuProps: { provider: ProviderItem; name?: string }) {
    const accounts = () => providerAccounts(integration(menuProps.provider))
    const active = () => activeProviderAccount(integration(menuProps.provider))
    const name = () => menuProps.name ?? names.label(menuProps.provider.id, menuProps.provider.name)
    const renaming = () => accounts().find((account) => account.id === accountView().renaming)

    return (
      <Show
        when={renaming()}
        fallback={
          <AccountMenuTrigger provider={menuProps.provider} name={name()} accounts={accounts()} active={active()} />
        }
      >
        {(account) => (
          <AccountNameInput
            value={account().label}
            class="settings-provider-account-input"
            onSave={(label) => accountActions.rename(account(), label)}
            onClose={() => dispatch({ type: "account.rename.closed" })}
          />
        )}
      </Show>
    )
  }

  function AccountMenuTrigger(menuProps: {
    provider: ProviderItem
    name: string
    accounts: ProviderAccount[]
    active: ProviderAccount | undefined
  }) {
    const accounts = () => menuProps.accounts
    const active = () => menuProps.active
    const name = () => menuProps.name
    const labels = () => providerAccountLabels(accounts())

    // The desktop page lists a connection the way the model picker does: numbered where two share a name.
    const label = (account: ProviderAccount) =>
      props.combined ? (labels().get(account.id) ?? account.label) : account.label

    return (
      <div class="settings-provider-account-actions">
        <Menu placement="bottom-end" gutter={6}>
          <Menu.Trigger
            as={Button}
            size="normal"
            variant="ghost-muted"
            class="settings-provider-account-trigger"
            aria-label={
              props.combined
                ? language.t("settings.modelVerification.currentConnection")
                : language.t("settings.providers.account.manage", { provider: name() })
            }
          >
            <Show when={props.combined}>
              <span>{language.t("settings.modelVerification.currentConnection")}:</span>
            </Show>
            <span>{active() ? label(active()!) : language.t("settings.modelVerification.defaultConnection")}</span>
            <Icon name="chevron-down" />
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Content class="settings-provider-account-menu" onEscapeKeyDown={(event) => event.stopPropagation()}>
              <Menu.Group>
                <Menu.GroupLabel>{language.t("settings.providers.account.group")}</Menu.GroupLabel>
                <Menu.RadioGroup
                  class="settings-provider-account-list"
                  value={active()?.id ?? (props.combined ? "default" : undefined)}
                  onChange={(credentialID) => {
                    const account = accounts().find((item) => item.id === credentialID)

                    if (account) activate(menuProps.provider, name(), account)
                  }}
                >
                  <Show when={!active() && props.combined}>
                    <Menu.RadioItem value="default" closeOnSelect>
                      {language.t("settings.modelVerification.defaultConnection")}
                    </Menu.RadioItem>
                  </Show>
                  <For each={accounts()}>
                    {(account) => (
                      <Menu.RadioItem value={account.id} closeOnSelect disabled={accountView().busy}>
                        <span class="settings-provider-account-label">{label(account)}</span>
                      </Menu.RadioItem>
                    )}
                  </For>
                </Menu.RadioGroup>
                <Show when={props.combined}>
                  <div
                    data-slot="settings-provider-account-hint"
                    class="px-2 pb-1.5 pt-1 text-[11px] font-[440] leading-[16px] text-v2-text-text-faint"
                  >
                    {language.t("dialog.model.account.global")}
                  </div>
                </Show>
              </Menu.Group>
              <Show when={props.combined}>
                <Menu.Item onSelect={() => setCombinedPage({ type: "connection", provider: menuProps.provider })}>
                  {language.t("settings.modelVerification.addConnection")}
                </Menu.Item>
              </Show>
            </Menu.Content>
          </Menu.Portal>
        </Menu>
        <Show when={active()}>
          <Menu placement="bottom-end" gutter={6}>
            <Menu.Trigger
              as={IconButton}
              variant="ghost-muted"
              size="large"
              icon={<Icon name="outline-dots" />}
              disabled={accountView().busy || !active()}
              aria-label={language.t("dialog.provider.accounts.options", {
                account: (active() && label(active()!)) ?? "",
              })}
            />
            <Menu.Portal>
              <Menu.Content onCloseAutoFocus={(event) => accountView().renaming && event.preventDefault()}>
                <Menu.Item
                  onSelect={() => {
                    const account = active()

                    if (account) dispatch({ type: "account.rename.started", credentialID: account.id })
                  }}
                >
                  {language.t("common.rename")}
                </Menu.Item>
                <Menu.Item
                  onSelect={() => {
                    const account = active()

                    if (account) remove(menuProps.provider, name(), account)
                  }}
                >
                  {language.t("dialog.provider.accounts.remove")}
                </Menu.Item>
              </Menu.Content>
            </Menu.Portal>
          </Menu>
        </Show>
      </div>
    )
  }

  if (props.combined) {
    const tab = () => {
      const page = combinedPage()

      return page.type === "add" ? page.tab : undefined
    }

    const presetID = () => {
      const page = combinedPage()

      return page.type === "add" && page.tab === "preset" ? page.preset : undefined
    }

    const connectionProvider = () => {
      const page = combinedPage()

      return page.type === "connection" ? page.provider : undefined
    }

    const editedConnection = () => {
      const page = combinedPage()

      return page.type === "edit-connection" ? page : undefined
    }

    const editButtons = new Map<string, HTMLButtonElement>()

    const returnFromEdit = (page: Extract<CombinedPage, { type: "edit-connection" }>) => {
      configEntries.invalidate()
      void accountActions.refresh().catch(() => undefined)
      setCombinedPage({ type: "provider", id: page.provider.id })
      queueMicrotask(() => editButtons.get(page.account.id)?.focus({ preventScroll: true }))
    }

    const pendingDetailID = () => {
      const page = combinedPage()

      return page.type === "provider" && pendingProvider() === page.id ? page.id : undefined
    }

    // Every preset the server knows, read from its integration list rather than a list kept here, so a new one
    // appears without a change to this page. An integration that only reads environment variables has nothing to add.
    const connection = (item: ProviderItem) => activeProviderAccount(integration(item))

    // An integration that only reads environment variables has no connectable method and no credential, so there is
    // no connection to add. Its models stay managed on the page, as before the connection list existed.
    const environmentOnly = (item: ProviderItem) => {
      const current = integration(item)

      return (
        !!current &&
        providerAccounts(current).length === 0 &&
        connectMethods(current).length === 0 &&
        (current.connections.some((entry) => entry.type === "env") ||
          current.methods.some((entry) => entry.type === "env"))
      )
    }

    const canRemove = (item: ProviderItem) => connected().length > 1 && isCustom(item)

    const removeProvider = (item: ProviderItem) => {
      const service = names.label(item.id, item.name)

      void dialog.push(() => (
        <DialogConfirmProviderRemoval
          title={language.t("settings.providers.custom.delete.title", { provider: service })}
          description={language.t("settings.providers.custom.delete.description")}
          action={language.t("settings.providers.custom.delete")}
          onConfirm={() => {
            models.forget(item.id)
            dispatch({
              type: "custom.delete.requested",
              providerID: item.id,
              integrationID: item.integrationID ?? item.id,
              providerName: service,
            })
          }}
        />
      ))
    }

    // The model list opens in its own dialog so the detail page stays a connection list. The dialog mounts outside
    // the settings tree, so it re-supplies the server context the way the other pushed dialogs here do.
    const manageModels = (item: ProviderItem) =>
      void dialog.push(() => (
        <ServerProvider conn={serverSdk.server}>
          <Dialog size="large" class="settings-provider-models-dialog">
            <DialogHeader>
              <DialogTitleGroup title={names.label(item.id, item.name)} />
            </DialogHeader>
            <DialogBody class="min-h-0 flex-1 overflow-y-auto">
              <ModelLibrary
                directory={props.directory}
                providerID={item.id}
                entries={entries()}
                catalog={models.listed().filter((model) => model.provider.id === item.id)}
                refresh={() => {
                  configEntries.invalidate()
                  void accountActions.refresh().catch(() => undefined)
                }}
              />
            </DialogBody>
          </Dialog>
        </ServerProvider>
      ))

    return (
      <>
        <div class="settings-tab-header">
          <div class="settings-tab-header-row">
            <div class="flex min-w-0 flex-col gap-1">
              <h2 class="settings-tab-title">{language.t("settings.providerModels.title")}</h2>
              <span class="text-11-regular text-v2-text-text-muted">
                {language.t("settings.providers.description")}
              </span>
            </div>
            <div class="settings-tab-header-actions">{props.headerAction}</div>
          </div>
        </div>
        <div class="settings-tab-body settings-tab-body--sectioned settings-providers" data-focus-scope>
          <Show
            when={
              combinedPage().type !== "list" &&
              combinedPage().type !== "connection" &&
              combinedPage().type !== "edit-connection"
            }
          >
            <Button
              variant="ghost-muted"
              size="normal"
              icon="chevron-left"
              class="settings-provider-back"
              disabled={accountView().busy}
              onClick={() => setCombinedPage({ type: "list" })}
            >
              {language.t("settings.providerModels.back")}
            </Button>
          </Show>
          <Show when={combinedPage().type === "list"}>
            <div class="settings-section">
              <div class="settings-section-header">
                <h3 class="settings-section-title">{language.t("settings.providers.section.connected")}</h3>
                <Button
                  size="normal"
                  variant="contrast"
                  icon="plus"
                  onClick={() => setCombinedPage({ type: "add", tab: "preset" })}
                >
                  {language.t("settings.providerModels.add")}
                </Button>
              </div>
              <SettingsList variant="catalog">
                <Show
                  when={connected().length}
                  fallback={
                    <div class="settings-provider-empty">{language.t("settings.providers.connected.empty")}</div>
                  }
                >
                  <For each={connected()}>
                    {(item) => {
                      const count = () =>
                        models
                          .listed()
                          .filter(
                            (model) =>
                              model.provider.id === item.id &&
                              models.visible({ providerID: item.id, modelID: model.id }),
                          ).length

                      return (
                        <button
                          type="button"
                          class="settings-provider-row w-full text-start"
                          onClick={() => setCombinedPage({ type: "provider", id: item.id })}
                        >
                          <div class="settings-provider-lead">
                            <Icon name="link" />
                            <div class="settings-provider-copy">
                              <div class="settings-provider-main">
                                <span class="settings-provider-name">
                                  <bdi dir="auto">{names.label(item.id, item.name)}</bdi>
                                </span>
                                <Show when={providerConnectionName(integration(item), item.name)}>
                                  {(label) => <span class="text-12-regular text-v2-text-text-muted">{label()}</span>}
                                </Show>
                              </div>
                              <Show when={authStatus(item)}>
                                {(status) => <p class="settings-provider-description">{language.t(status())}</p>}
                              </Show>
                            </div>
                          </div>
                          <span class="text-12-regular text-v2-text-text-muted">
                            {language.plural("settings.providerModels.visible", count(), { count: count() })}
                          </span>
                          <Icon name="chevron-right" />
                        </button>
                      )
                    }}
                  </For>
                </Show>
              </SettingsList>
              <ModelLibrary
                directory={props.directory}
                entries={entries()}
                refresh={() => configEntries.invalidate()}
              />
            </div>
          </Show>
          <Show when={combinedPage().type === "add"}>
            <div class="settings-section">
              <h3 class="settings-tab-title">{language.t("settings.providerModels.add")}</h3>
              <div class="bean-provider-tabs">
                <Button
                  variant="ghost-muted"
                  size="normal"
                  aria-pressed={tab() === "preset"}
                  onClick={() => setCombinedPage({ type: "add", tab: "preset" })}
                >
                  {language.t("settings.providerModels.preset")}
                </Button>
                <Button
                  variant="ghost-muted"
                  size="normal"
                  aria-pressed={tab() === "custom"}
                  onClick={() => setCombinedPage({ type: "add", tab: "custom" })}
                >
                  {language.t("settings.providerModels.custom")}
                </Button>
              </div>
              <Show
                when={tab() === "preset"}
                fallback={
                  <CustomProviderForm
                    directory={props.directory}
                    mode="add"
                    onCancel={() => setCombinedPage({ type: "list" })}
                    onSaved={(id) => {
                      setPendingProvider(id)
                      setCombinedPage({ type: "provider", id })
                    }}
                  />
                }
              >
                <Show
                  when={presetID()}
                  keyed
                  fallback={
                    <SettingsList variant="catalog">
                      <PresetList
                        integrations={integrations.list()}
                        query={presetFilter()}
                        onQuery={setPresetFilter}
                        onConnect={(providerID) => setCombinedPage({ type: "add", tab: "preset", preset: providerID })}
                      />
                    </SettingsList>
                  }
                >
                  {(providerID) => (
                    <ServerProvider conn={serverSdk.server}>
                      <PresetProviderForm
                        directory={props.directory}
                        providerID={providerID}
                        onConnected={(id) => {
                          dispatch({ type: "provider.reconnected", providerID: id })
                          setPendingProvider(id)
                          setCombinedPage({ type: "provider", id })
                        }}
                      />
                    </ServerProvider>
                  )}
                </Show>
              </Show>
            </div>
          </Show>
          <Show when={connectionProvider() && configEntries.view().status !== "ready"}>
            <Button
              variant="ghost-muted"
              icon="chevron-left"
              onClick={() => {
                const provider = connectionProvider()

                if (provider) setCombinedPage({ type: "provider", id: provider.id })
              }}
            >
              {language.t("settings.providerModels.back")}
            </Button>
            <div class="flex items-center gap-2 text-13-regular text-v2-text-text-muted" role="status">
              <Show
                when={configEntries.view().status !== "error"}
                fallback={
                  <Button variant="neutral" onClick={() => configEntries.retry()}>
                    {language.t("common.retry")}
                  </Button>
                }
              >
                <Loader class="size-4 shrink-0" />
                {language.t("common.loading")}
              </Show>
            </div>
          </Show>
          <Show when={configEntries.view().status === "ready" && connectionProvider()} keyed>
            {(provider) => (
              <ConnectionForm
                directory={props.directory}
                providerID={provider.id}
                integrationID={provider.integrationID ?? provider.id}
                definition={isCustom(provider) ? currentDefinition(provider) : undefined}
                name={names.label(provider.id, provider.name)}
                onCancel={() => setCombinedPage({ type: "provider", id: provider.id })}
                onConnected={() => {
                  dispatch({ type: "provider.reconnected", providerID: provider.id })
                  configEntries.invalidate()
                  void accountActions.refresh().catch(() => undefined)
                  setCombinedPage({ type: "provider", id: provider.id })
                }}
              />
            )}
          </Show>
          <Show when={editedConnection()} keyed>
            {(page) => (
              <Show
                when={configEntries.view().status === "ready"}
                fallback={
                  <>
                    <Button variant="ghost-muted" icon="chevron-left" onClick={() => returnFromEdit(page)}>
                      {language.t("settings.providerModels.back")}
                    </Button>
                    <Show
                      when={configEntries.view().status !== "error"}
                      fallback={
                        <Button variant="neutral" onClick={() => configEntries.retry()}>
                          {language.t("common.retry")}
                        </Button>
                      }
                    >
                      <div role="status">
                        <Loader class="size-4" /> {language.t("common.loading")}
                      </div>
                    </Show>
                  </>
                }
              >
                <EditConnectionForm
                  directory={props.directory}
                  providerID={page.provider.id}
                  integrationID={page.provider.integrationID ?? page.provider.id}
                  account={page.account}
                  definition={isCustom(page.provider) ? currentDefinition(page.provider, page.account) : undefined}
                  name={names.label(page.provider.id, page.provider.name)}
                  onCancel={() => returnFromEdit(page)}
                  onSaved={() => returnFromEdit(page)}
                />
              </Show>
            )}
          </Show>
          <Show when={combinedPage().type === "provider"}>
            <Show
              when={selectedProvider()}
              fallback={
                <div class="flex flex-col items-start gap-4">
                  <Show when={pendingDetailID()}>
                    <div class="flex items-center gap-2 text-13-regular text-v2-text-text-muted" role="status">
                      <Loader class="size-4 shrink-0" />
                      {language.t("common.loading")}
                    </div>
                  </Show>
                </div>
              }
            >
              {(item) => (
                <>
                  <Show when={!environmentOnly(item())}>
                    <div class="settings-section">
                      <div class="settings-section-header">
                        <h3 class="settings-tab-title truncate">
                          <bdi dir="auto">{names.label(item().id, item().name)}</bdi>
                        </h3>
                        <Button
                          variant="neutral"
                          size="normal"
                          disabled={accountView().busy}
                          onClick={() => setCombinedPage({ type: "connection", provider: item() })}
                        >
                          {language.t("settings.modelVerification.addConnection")}
                        </Button>
                      </div>
                      <div role="radiogroup" aria-label={names.label(item().id, item().name)} data-focus-scope>
                        <Show when={providerAccounts(integration(item())).length === 0}>
                          <div class="settings-provider-empty">{language.t("settings.providers.connections.empty")}</div>
                        </Show>
                        <For each={providerAccounts(integration(item())).toSorted((a, b) => a.id.localeCompare(b.id))}>
                          {(account) => {
                            const label = () =>
                              providerAccountLabels(providerAccounts(integration(item()))).get(account.id) ??
                              account.label

                            return (
                              <div class="settings-provider-account-row">
                                <label class="settings-provider-account-choice">
                                  <input
                                    type="radio"
                                    name={`provider-${item().id}-connection`}
                                    checked={(accountView().activating ?? connection(item())?.id) === account.id}
                                    disabled={accountView().busy}
                                    onChange={() => activate(item(), names.label(item().id, item().name), account)}
                                    value={account.id}
                                  />
                                  <bdi dir="auto">{label()}</bdi>
                                </label>
                                <Button
                                  variant="ghost-muted"
                                  size="normal"
                                  disabled={accountView().busy}
                                  ref={(element: HTMLButtonElement) => editButtons.set(account.id, element)}
                                  onClick={() =>
                                    setCombinedPage({ type: "edit-connection", provider: item(), account })
                                  }
                                >
                                  {language.t("common.edit")}
                                </Button>
                                <Button
                                  variant="ghost-muted"
                                  size="normal"
                                  disabled={accountView().busy}
                                  onClick={() => remove(item(), names.label(item().id, item().name), account, label())}
                                >
                                  {language.t("common.delete")}
                                </Button>
                              </div>
                            )
                          }}
                        </For>
                      </div>
                      {/* The provider definition and its model list are managed from here; each connection keeps its own row-level edit. */}
                      <div class="settings-provider-remove gap-2">
                        <Show when={isCustom(item())}>
                          <Button variant="ghost-muted" size="normal" onClick={() => editCustom(item())}>
                            {language.t("common.edit")}
                          </Button>
                        </Show>
                        <Button variant="ghost-muted" size="normal" onClick={() => manageModels(item())}>
                          {language.t("settings.providers.connections.manageModels")}
                        </Button>
                        <Show when={canRemove(item())}>
                          <Button
                            variant="ghost-muted"
                            size="normal"
                            class="settings-provider-remove-button"
                            onClick={() => removeProvider(item())}
                          >
                            {language.t("settings.providers.custom.delete")}
                          </Button>
                        </Show>
                      </div>
                    </div>
                  </Show>
                  <Show when={environmentOnly(item())}>
                    <div class="settings-section">
                      <div class="settings-section-header">
                        <h3 class="settings-tab-title truncate">
                          <bdi dir="auto">{names.label(item().id, item().name)}</bdi>
                        </h3>
                      </div>
                      <div class="settings-provider-empty">{language.t("settings.providers.connections.environment")}</div>
                      <ModelLibrary
                        directory={props.directory}
                        providerID={item().id}
                        entries={entries()}
                        catalog={models.listed().filter((model) => model.provider.id === item().id)}
                        refresh={() => {
                          configEntries.invalidate()
                          void accountActions.refresh().catch(() => undefined)
                        }}
                      />
                    </div>
                  </Show>
                </>
              )}
            </Show>
          </Show>
        </div>
      </>
    )
  }

  return (
    <>
      <div class="settings-tab-header">
        <div class="settings-tab-header-row">
          <div class="flex min-w-0 flex-col gap-1">
            <h2 class="settings-tab-title">{language.t("settings.providers.title")}</h2>
            <span class="text-11-regular text-v2-text-text-muted">{language.t("settings.providers.description")}</span>
          </div>
          <div class="settings-tab-header-actions">{props.headerAction}</div>
        </div>
      </div>

      <div class="settings-tab-body settings-tab-body--sectioned settings-providers">
        <div class="settings-section" data-component="connected-providers-section">
          <div class="settings-section-header">
            <h3 class="settings-section-title">{language.t("settings.providers.section.connected")}</h3>
            <Button size="normal" variant="neutral" icon="plus" onClick={addCustom}>
              {language.t("settings.providers.custom.add")}
            </Button>
          </div>
          <SettingsList variant="catalog">
            <Show
              when={displayed().length > 0}
              fallback={<div class="settings-provider-empty">{language.t("settings.providers.connected.empty")}</div>}
            >
              <For each={displayed()}>
                {(item) => {
                  const managedGroup = () => (consoleGroup()?.root.id === item.id ? consoleGroup() : undefined)

                  return (
                    <Show
                      when={managedGroup()}
                      fallback={
                        <div class="settings-provider-row group">
                          <div class="settings-provider-lead">
                            <ProviderModelIcon provider={item} class="settings-provider-icon shrink-0" />

                            <Show
                              when={isCustom(item)}
                              fallback={
                                <div class="settings-provider-main">
                                  <span class="settings-provider-name truncate">{names.label(item.id, item.name)}</span>
                                  <Badge title={projectHint(item)}>{type(item)}</Badge>
                                </div>
                              }
                            >
                              <div class="settings-provider-copy">
                                <div class="settings-provider-main">
                                  <span class="settings-provider-name truncate">{names.label(item.id, item.name)}</span>
                                  <Badge>{type(item)}</Badge>
                                </div>
                                <Show when={customModels(item)}>
                                  {(models) => <p class="settings-provider-description">{models()}</p>}
                                </Show>
                              </div>
                            </Show>
                          </div>
                          <Show when={isCustom(item)} fallback={<RowControls provider={item} />}>
                            <div class="settings-provider-actions">
                              <RowControls provider={item} />
                              <CustomProviderMenu provider={item} name={names.label(item.id, item.name)} />
                            </div>
                          </Show>
                        </div>
                      }
                    >
                      {(group) => (
                        <div class="settings-provider-console group">
                          <div class="settings-provider-console-header">
                            <div class="settings-provider-lead">
                              <OpenCodeLogo class="settings-provider-icon size-4 shrink-0" />
                              <div class="settings-provider-console-summary">
                                <div class="settings-provider-main">
                                  <span class="settings-provider-name truncate">
                                    {names.label(group().root.id, language.t("provider.connect.opencode.name"))}
                                  </span>
                                  <Badge>{group().workspace}</Badge>
                                </div>
                                <Show when={group().providers.length > 1}>
                                  <button
                                    type="button"
                                    class="settings-provider-console-toggle"
                                    aria-expanded={consoleExpanded()}
                                    onClick={() => setConsoleExpanded((value) => !value)}
                                  >
                                    <span>
                                      {language.plural(
                                        "settings.providers.console.available",
                                        group().providers.length,
                                        { count: group().providers.length },
                                      )}
                                    </span>
                                    <Icon
                                      name="chevron-right"
                                      classList={{
                                        "settings-provider-console-chevron": true,
                                        open: consoleExpanded(),
                                      }}
                                    />
                                  </button>
                                </Show>
                              </div>
                            </div>
                            <Show
                              when={canManageAccounts(item)}
                              fallback={
                                <Button
                                  size="normal"
                                  variant="ghost-muted"
                                  onClick={() =>
                                    disconnect(item, names.label(item.id, language.t("provider.connect.opencode.name")))
                                  }
                                >
                                  {language.t("common.disconnect")}
                                </Button>
                              }
                            >
                              <AccountMenu
                                provider={item}
                                name={names.label(item.id, language.t("provider.connect.opencode.name"))}
                              />
                            </Show>
                          </div>
                          <Show when={consoleExpanded()}>
                            <div class="settings-provider-console-list">
                              <div class="settings-provider-console-separator" aria-hidden="true" />
                              <For each={group().providers}>
                                {(provider) => (
                                  <button
                                    type="button"
                                    class="settings-provider-console-item"
                                    onClick={() => props.onSelectProvider?.(provider.id)}
                                  >
                                    <span>{consoleProviderName(group(), names.label(provider.id, provider.name))}</span>
                                    <Icon name="chevron-right" class="settings-provider-console-item-chevron" />
                                  </button>
                                )}
                              </For>
                            </div>
                          </Show>
                        </div>
                      )}
                    </Show>
                  )
                }}
              </For>
            </Show>
          </SettingsList>
        </div>

        <div class="settings-section">
          <h3 class="settings-section-title">{language.t("settings.providers.section.popular")}</h3>
          <SettingsList variant="catalog">
            <For each={popular()}>
              {(item) => (
                <div class="settings-provider-row">
                  <div class="settings-provider-lead">
                    <ProviderModelIcon provider={item} class="settings-provider-icon shrink-0" />

                    <div class="settings-provider-copy">
                      <div class="settings-provider-main">
                        <span class="settings-provider-name">{names.label(item.id, item.name)}</span>
                        <Show when={item.id === "opencode" || item.id === "opencode-go"}>
                          <Badge>{language.t("dialog.provider.tag.recommended")}</Badge>
                        </Show>
                      </div>
                      <Show when={note(item.id)}>
                        {(key) => <p class="settings-provider-description">{language.t(key())}</p>}
                      </Show>
                    </div>
                  </div>
                  <Button size="normal" variant="neutral" icon="plus" onClick={() => connect(item.id)}>
                    {language.t("common.connect")}
                  </Button>
                </div>
              )}
            </For>
          </SettingsList>

          <button type="button" class="settings-providers-view-all" onClick={() => connect()}>
            {language.t("dialog.provider.viewAll")}
          </button>
        </div>
      </div>
    </>
  )
}

// The row leaves the list as soon as the removal starts, so the dialog closes before the request settles.
function DialogConfirmProviderRemoval(props: {
  title: string
  description: string
  action: string
  onConfirm: () => void
}) {
  const dialog = useDialog()
  const language = useLanguage()

  const confirm = () => {
    if (dialog.closing) return
    dialog.close()
    props.onConfirm()
  }

  return (
    <Dialog fit>
      <DialogHeader hideClose>
        <DialogTitleGroup title={props.title} description={props.description} />
      </DialogHeader>
      <DialogFooter>
        <Button variant="ghost" autofocus disabled={dialog.closing} onClick={() => dialog.close()}>
          {language.t("common.cancel")}
        </Button>
        <Button variant="danger" disabled={dialog.closing} onClick={confirm}>
          {props.action}
        </Button>
      </DialogFooter>
    </Dialog>
  )
}
