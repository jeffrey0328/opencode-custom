import { Button } from "@opencode/ui/button"
import { useDialog } from "@opencode/ui/context/dialog"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitleGroup } from "@opencode/ui/dialog"
import { Field } from "@opencode/ui/field"
import { Icon } from "@opencode/ui/icon"
import { IconButton } from "@opencode/ui/icon-button"
import { Loader } from "@opencode/ui/loader"
import { Select } from "@opencode/ui/select"
import { TextInput } from "@opencode/ui/text-input"
import type { ConfigProvider } from "@opencode/schema/config/provider"
import { Predicate } from "effect"
import {
  batch,
  createEffect,
  createMemo,
  createResource,
  createSignal,
  Index,
  onCleanup,
  Show,
  untrack,
} from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { ServerProvider } from "@/runtime/server/current"
import { useProviderNames } from "@/providers/names"
import { useIntegrations } from "@/providers/catalog/integrations"
import type { useModels } from "@/providers/models/models"
import { activeProviderAccount, providerAccounts, type ProviderAccount } from "./accounts"
import { formatServerError } from "@/runtime/server/errors"
import { errorStatus } from "@/shell/errors/description"
import { showToast } from "@/shell/notifications/toast"
import { connectionModels, modelList, modelParameters, parameterLibrary } from "./model-parameters"
import { ConfirmModelDelete } from "./model-library"
import { modelDiscoveryReason } from "./model-verification"
import { ModelFetchDialog } from "./model-fetch-dialog"
import { ModelContextSlider } from "./model-context-slider"
import { isValidContext } from "./model-context-scale"
import { useProviderAccountActions } from "./account-actions"
import { connectionTakeoverBranch, connectionTakeoverPatch } from "./connection-takeover"
import { ProviderReloginDialog } from "./relogin-dialog"
import { customProviderDefinition, type CustomProviderInfo } from "./custom"
import {
  createCustomProviderFormState,
  customProviderAccountConfigChanged,
  customProviderCredentialRejected,
  customProviderFetchReady,
  customProviderFormBusy,
  customProviderFormView,
  customProviderEditedEntry,
  customProviderModelListPatch,
  customProviderPreparedEntry,
  effectiveGoogleBaseURL,
  isGoogleEndpointUnchanged,
  isRequestURL,
  transitionCustomProviderForm,
  CUSTOM_PROVIDER_THINKING_LEVELS,
  GOOGLE_OFFICIAL_BASE_URL,
  type CustomProviderFormEffect,
  type CustomProviderFormErrors,
  type CustomProviderFormEvent,
  type CustomProviderDraft,
  type CustomProviderProtocol,
  type CustomProviderThinkingLevel,
  type GoogleEndpointMode,
} from "./custom-form-machine"
import "@/settings/settings.css"

/**
 * Adds a provider to the global configuration, or edits the one it was opened for. A typed API key is stored as a
 * credential after the provider is saved; a key the server refuses leaves the saved provider in place and says so.
 */
type CustomProviderFormProps = {
  directory?: string
  mode: "add" | "edit"
  providerID?: string
  presetName?: string
  envMode?: boolean
  defaultEnv?: string
  definition?: CustomProviderInfo
  connectionOnly?: boolean
  integrationID?: string
  account?: ProviderAccount
  catalog?: ReturnType<ReturnType<typeof useModels>["listed"]>
  onConnectionName?: (name: string) => void
  onBusyChange?: (busy: boolean) => void
  onSaved?: (id: string) => void
}

const THINKING_LABEL = {
  none: "model.thinking.level.none",
  low: "model.thinking.level.low",
  medium: "model.thinking.level.medium",
  high: "model.thinking.level.high",
  xhigh: "model.thinking.level.xhigh",
  max: "model.thinking.level.max",
} as const satisfies Record<CustomProviderThinkingLevel, string>

export function DialogCustomProvider(props: CustomProviderFormProps) {
  const dialog = useDialog()
  const language = useLanguage()

  return (
    <Dialog fit class="settings-custom-provider-dialog">
      <DialogHeader>
        <DialogTitleGroup
          title={language.t(
            props.mode === "add" ? "settings.providers.custom.add.title" : "settings.providers.custom.edit.title",
          )}
        />
      </DialogHeader>
      <CustomProviderForm
        {...props}
        onCancel={() => dialog.close()}
        onSaved={(id) => {
          dialog.close()
          props.onSaved?.(id)
        }}
      />
    </Dialog>
  )
}

export function CustomProviderForm(props: CustomProviderFormProps & { onCancel?: () => void }) {
  const dialog = useDialog()
  const language = useLanguage()
  const serverSdk = useServerSDK()
  const names = useProviderNames()
  const integrations = useIntegrations(() => props.directory)

  const [builtinFree] = createResource(() =>
    serverSdk.api.model
      .list(props.directory ? { location: { directory: props.directory } } : undefined, {
        signal: AbortSignal.timeout(15_000),
      })
      .then((result) => result.data.filter((model) => model.experimental?.builtinFree))
      .catch(() => []),
  )

  const protectedModels = (providerID: string) =>
    (builtinFree() ?? []).filter((model) => model.providerID === providerID).map((model) => model.id)

  const [connection, setConnection] = createSignal("")
  const accountActions = useProviderAccountActions(() => props.directory)

  const initial = createCustomProviderFormState({
    mode: props.mode,
    providerID: props.providerID,
    presetName: props.presetName,
    envMode: props.envMode,
    defaultEnv: props.defaultEnv,
    definition: props.definition,
    connectionOnly: props.connectionOnly,
    accountEdit: !!props.account,
    subscription: !!props.account && props.account.method !== "key",
  })

  const [machine, setMachine] = createSignal(initial)

  const view = createMemo(() => customProviderFormView(machine()))
  const location = props.directory ? { directory: props.directory } : undefined
  // One fetched-model list is open at a time; the dialog effect opens it again only after the previous one left.
  let fetchDialogOpen = false
  // The connections before a re-login's sign-in, so the handover can find the credential the sign-in added.
  let reloginBefore: Promise<readonly string[] | undefined> | undefined

  const target = (draft: CustomProviderDraft) => {
    const state = untrack(machine)
    const apiKey = initial.envMode ? undefined : draft.apiKey.trim() || undefined

    const googleBaseURL = state.googleEndpointChoice
      ? props.account && !apiKey && isGoogleEndpointUnchanged(draft, state.savedBaseURL) && !state.savedBaseURL.trim()
        ? undefined
        : effectiveGoogleBaseURL(draft)
      : undefined

    return {
      providerID: draft.id.trim(),
      location,
      apiKey,
      env: initial.envMode ? draft.envVar.trim() || undefined : undefined,
      // A completed re-login replaces the connection's credential; requests and saves follow the new one.
      credentialID:
        initial.envMode || draft.apiKey.trim() ? undefined : (state.replacedCredentialID ?? props.account?.id),
      baseURL: state.googleEndpointChoice ? googleBaseURL : initial.preset ? undefined : draft.baseURL.trim(),
      protocol: state.googleEndpointChoice ? "google" : initial.preset ? undefined : draft.protocol,
    }
  }

  const dispatch = (event: CustomProviderFormEvent) => {
    const previous = untrack(machine)
    const next = transitionCustomProviderForm(previous, event)

    if (next.state !== previous) setMachine(next.state)

    if (
      (next.state.connectionOnly || next.state.envMode || !!props.account) &&
      (!(previous.connectionOnly || previous.envMode) ||
        customProviderFormBusy(previous) !== customProviderFormBusy(next.state))
    )
      props.onBusyChange?.(customProviderFormBusy(next.state))
    next.effects.forEach(run)
  }

  const run = (effect: CustomProviderFormEffect) => {
    if (effect.type === "edit.load") {
      const credentialID = initial.envMode
        ? undefined
        : (props.account?.id ??
          activeProviderAccount(
            integrations.list().find((item) => item.id === (props.integrationID ?? props.providerID)),
          )?.id)

      void serverSdk.api.config.get(location ? { location } : undefined, { signal: AbortSignal.timeout(15_000) }).then(
        (entries) => {
          const current = activeProviderAccount(
            integrations.list().find((item) => item.id === (props.integrationID ?? props.providerID)),
          )?.id

          if (!props.account && !initial.envMode && current !== credentialID) {
            dispatch({
              type: "edit.failed",
              attempt: effect.attempt,
              error: new Error(language.t("common.requestFailed")),
            })

            return
          }

          const scoped = connectionModels(entries, props.account?.id, props.providerID ?? "")

          const hasScoped = entries.some(
            (entry) =>
              entry.type === "document" &&
              Object.values(entry.info.experimental?.connection_models ?? {}).some(
                (providers) => providers[props.providerID ?? ""] !== undefined,
              ),
          )

          const definedBaseURL = customProviderDefinition(entries, props.providerID ?? "")?.settings?.baseURL

          const list = props.account
            ? (scoped?.list ?? (hasScoped ? {} : modelList(entries)[props.providerID ?? ""]))
            : modelList(entries)[props.providerID ?? ""]

          dispatch({
            type: "edit.loaded",
            attempt: effect.attempt,
            list,
            credentialID,
            library: parameterLibrary(entries),
            defaults:
              (props.account && props.account.id === current) || (initial.envMode && !current)
                ? Object.fromEntries(
                    (props.catalog ?? [])
                      .filter((model) => model.provider.id === props.providerID)
                      .map((model) => [
                        model.id,
                        {
                          context: model.limit?.context,
                          levels: Object.keys(model.variants ?? {}).filter((level) => level !== "thinking"),
                        },
                      ]),
                  )
                : {},
            models: props.account && scoped ? (scoped.models ?? {}) : undefined,
            baseURL: scoped?.base_url ?? (Predicate.isString(definedBaseURL) ? definedBaseURL : ""),
          })

          if (props.account && props.account.id !== current) {
            new Set([...Object.keys(list ?? {}), ...Object.keys(scoped?.models ?? {})]).forEach((id) =>
              run({ type: "suggest", id, providerID: props.providerID ?? "" }),
            )
          }
        },
        (error) => dispatch({ type: "edit.failed", attempt: effect.attempt, error }),
      )

      return
    }

    if (effect.type === "discover") {
      const input = target(effect.draft)
      const signal = AbortSignal.timeout(15_000)

      void Promise.all([
        serverSdk.api.experimental.model.discover(input, { signal }),
        serverSdk.api.config.get(location ? { location } : undefined, { signal }),
      ]).then(
        ([result, entries]) =>
          dispatch({
            type: "models.fetch.succeeded",
            attempt: effect.attempt,
            models: result.data,
            apiPath: result.apiPath ?? undefined,
            added: [
              ...protectedModels(input.providerID),
              ...(props.account
                ? [
                    ...Object.keys(untrack(machine).savedList ?? {}),
                    ...Object.keys(untrack(machine).original?.models ?? {}),
                  ]
                : untrack(machine).connectionOnly
                  ? []
                  : [
                      ...Object.keys(modelList(entries)[input.providerID] ?? {}),
                      ...Object.keys(customProviderDefinition(entries, input.providerID)?.models ?? {}),
                    ]),
            ],
          }),
        (error) =>
          dispatch({
            type: "models.fetch.failed",
            attempt: effect.attempt,
            error: signal.aborted ? { kind: "model_discovery", field: "timeout" } : error,
          }),
      )

      return
    }

    if (effect.type === "models.fetch.dialog") {
      if (fetchDialogOpen) return

      fetchDialogOpen = true
      void dialog.push(
        () => (
          <ModelFetchDialog
            open={view().fetch?.status === "ready"}
            models={fetched()?.models ?? []}
            selected={fetched()?.selected ?? []}
            added={modelPresent}
            disabled={(() => {
              const fetch = view().fetch

              return view().disabled || fetch?.status !== "ready" || !fetch.selected.length
            })()}
            toggle={(id) => dispatch({ type: "models.fetch.toggled", id })}
            apply={() => dispatch({ type: "models.fetch.applied" })}
            retry={(() => {
              const fetch = view().fetch

              // Only an empty list can retry from inside the dialog; a failure reports outside it.
              if (!(fetch?.status === "ready" && !fetch.models.length)) return

              return () =>
                batch(() => {
                  dispatch({ type: "models.fetch.cancelled" })
                  dispatch({ type: "models.fetch.opened" })
                })
            })()}
          />
        ),
        () => {
          fetchDialogOpen = false

          // Closing the list leaves the fetch; a fetch a re-login already replaced is not cancelled here.
          if (view().fetch?.status === "ready") dispatch({ type: "models.fetch.cancelled" })
        },
      )

      return
    }

    if (effect.type === "models.fetch.notify") {
      const reason = modelDiscoveryReason(effect.error)

      showToast({
        variant: "error",
        title:
          reason && reason !== "failed"
            ? language.t(`settings.modelVerification.${reason}`)
            : language.t("settings.providers.custom.models.fetch.failed"),
        actions: [
          { label: language.t("common.retry"), onClick: () => dispatch({ type: "models.fetch.opened" }) },
          // A subscription connection with expired credentials offers a fresh sign-in; a key connection asks for its key.
          ...(props.account && props.account.method !== "key" && reason === "authentication"
            ? [
                {
                  label: language.t("settings.modelVerification.relogin"),
                  onClick: () => dispatch({ type: "relogin.requested" }),
                },
              ]
            : []),
        ],
      })

      return
    }

    if (effect.type === "relogin.open") {
      const integrationID = props.integrationID ?? props.providerID ?? ""

      reloginBefore = serverSdk.api.integration
        .get({ integrationID, location }, { signal: AbortSignal.timeout(15_000) })
        .then((response) => providerAccounts(response.data).map((item) => item.id))
        .catch(() => undefined)

      // The dialog mounts outside the settings tree, so it re-supplies the server context.
      void dialog.push(
        () => (
          <ServerProvider conn={serverSdk.server}>
            <ProviderReloginDialog
              directory={props.directory}
              integrationID={integrationID}
              method={props.account?.method === "external" ? "external" : "oauth"}
              onSignedIn={() => dispatch({ type: "relogin.signed-in", attempt: effect.attempt })}
            />
          </ServerProvider>
        ),
        () => dispatch({ type: "relogin.cancelled", attempt: effect.attempt }),
      )

      return
    }

    if (effect.type === "relogin.takeover") {
      void takeover(effect).catch((error) =>
        dispatch({ type: "relogin.takeover.failed", attempt: effect.attempt, error }),
      )

      return
    }

    if (effect.type === "relogin.notify.failed") {
      showToast({
        variant: "error",
        title: language.t("settings.modelVerification.reloginFailed"),
        description: formatServerError(effect.error, language.t),
        actions: [{ label: language.t("common.retry"), onClick: () => dispatch({ type: "relogin.requested" }) }],
      })

      return
    }

    if (effect.type === "suggest") {
      void serverSdk.api.experimental.model
        .suggest(
          {
            providerID: effect.providerID,
            id: effect.id,
            location: props.directory ? { directory: props.directory } : undefined,
          },
          { signal: AbortSignal.timeout(15_000) },
        )
        .then(
          (result) => dispatch({ type: "model.suggested", id: effect.id, parameters: result.data }),
          () => undefined,
        )

      return
    }

    if (effect.type === "catalog.refresh") {
      void accountActions.refresh().catch(() => undefined)

      return
    }

    if (effect.type === "saved") {
      props.onSaved?.(effect.id)

      return
    }

    void save(effect).catch((error) =>
      dispatch({ type: "save.failed", attempt: effect.attempt, stage: "config", error }),
    )
  }

  // Hands the old connection's saved branch to the credential the fresh sign-in added: the config branch first, the
  // old credential's name and removal last, so a failure at any step leaves the old connection and its settings intact.
  const takeover = async (effect: Extract<CustomProviderFormEffect, { type: "relogin.takeover" }>) => {
    const account = props.account

    if (!account) throw new Error(language.t("common.requestFailed"))

    const providerID = props.providerID ?? ""
    const integrationID = props.integrationID ?? providerID
    let credentialID = effect.credentialID

    if (!credentialID) {
      const before = await reloginBefore

      if (!before) throw new Error(language.t("common.requestFailed"))

      const response = await serverSdk.api.integration.get(
        { integrationID, location },
        { signal: AbortSignal.timeout(15_000) },
      )

      const added = providerAccounts(response.data).filter((item) => !before.includes(item.id))

      if (added.length !== 1) throw new Error(language.t("common.requestFailed"))
      credentialID = added[0].id
    }

    const entries = await serverSdk.api.config.get(location ? { location } : undefined, {
      signal: AbortSignal.timeout(15_000),
    })

    const branch = connectionTakeoverBranch(entries, account.id, providerID)

    // A legacy connection never kept a branch of its own; the provider definition already serves the new credential.
    if (branch)
      await serverSdk.api.experimental.config.update(
        connectionTakeoverPatch({
          providerID,
          credentialID,
          branch,
          definition: customProviderDefinition(entries, providerID),
        }),
        { signal: AbortSignal.timeout(15_000) },
      )

    await serverSdk.api.credential.update(
      { credentialID, label: account.label },
      { signal: AbortSignal.timeout(15_000) },
    )

    // A retry after a failed handover may find the old credential already gone; removing it again would only fail.
    const current = await serverSdk.api.integration.get(
      { integrationID, location },
      { signal: AbortSignal.timeout(15_000) },
    )

    if (providerAccounts(current.data).some((item) => item.id === account.id))
      await serverSdk.api.credential.remove({ credentialID: account.id })

    await accountActions.refresh().catch(() => undefined)
    dispatch({ type: "relogin.takeover.succeeded", attempt: effect.attempt, credentialID })
  }

  const save = async (effect: Extract<CustomProviderFormEffect, { type: "save" }>) => {
    const attempt = effect.attempt

    const current = () => {
      const state = untrack(machine)

      return state.status === "saving" && state.attempt === attempt
    }

    const googleChoice = untrack(machine).googleEndpointChoice
    const effectiveBaseURL = googleChoice ? effectiveGoogleBaseURL(effect.draft) : undefined

    if (props.account && !customProviderAccountConfigChanged(untrack(machine))) {
      const experimental = effect.apiKey
        ? {
            key: effect.apiKey,
            baseURL: googleChoice ? effectiveBaseURL : props.definition ? effect.draft.baseURL.trim() : undefined,
          }
        : undefined

      await serverSdk.api.credential.update(
        {
          credentialID: untrack(machine).replacedCredentialID ?? props.account.id,
          label: effect.draft.name.trim(),
          experimental,
        },
        { signal: AbortSignal.timeout(15_000) },
      )

      if (!current()) return
      await accountActions.refresh().catch(() => undefined)
      dispatch({ type: "save.succeeded", attempt })

      return
    }

    const models = untrack(machine).connectionOnly
      ? effect.draft.models.filter((row) => row.id.trim())
      : effect.connectionOnly
        ? []
        : effect.draft.models.filter((row) => row.id.trim())

    const [entries, results] = await Promise.all([
      serverSdk.api.config.get(location ? { location } : undefined, { signal: AbortSignal.timeout(15_000) }),
      Promise.all(
        (props.account ? [] : models).map(async (row) => {
          const id = row.id.trim()

          const result = await serverSdk.api.experimental.model
            .suggest({ providerID: effect.id, id, location }, { signal: AbortSignal.timeout(15_000) })
            .catch(() => undefined)

          return [id, result?.data ?? effect.suggestions[id]] as const
        }),
      ),
    ])

    if (!current()) return
    const editCredentialID = untrack(machine).editCredentialID

    if (props.mode === "edit" && editCredentialID && !props.account && !initial.envMode) {
      const integration = await serverSdk.api.integration.get(
        { integrationID: props.integrationID ?? effect.id, location },
        { signal: AbortSignal.timeout(15_000) },
      )

      if (!current()) return

      if (activeProviderAccount(integration.data)?.id !== editCredentialID)
        throw new Error(language.t("common.requestFailed"))
    }

    const connectionOnly = untrack(machine).connectionOnly
    const library = connectionOnly ? {} : parameterLibrary(entries)
    const suggestions = Object.fromEntries(results)
    const existing = connectionOnly ? undefined : modelList(entries)[effect.id]

    const visibility = Object.fromEntries<ConfigProvider.ModelEntry>(Object.entries(effect.visibility))

    if (!initial.preset) {
      models.forEach((row) => {
        const id = row.id.trim()
        const previous = existing?.[id]

        if (!row.manualFields.includes("context") || previous?.parameters?.context === undefined) return
        visibility[id] = { ...previous, parameters: { ...previous.parameters, context: undefined } }
      })
    }

    const preset = () =>
      Object.fromEntries(
        models.map((row) => {
          const id = row.id.trim()
          const previous = existing?.[id]?.parameters

          const overrides = modelParameters(
            row.manual,
            row.manualFields.includes("context") && !row.context ? { ...previous, context: undefined } : previous,
            undefined,
            undefined,
          )

          const parameters = modelParameters(overrides, library[id], row.discovered, suggestions[id])

          return [id, { visible: true, parameters }]
        }),
      )

    const custom = () => {
      const boundary = entries.findIndex((entry) => entry.type === "directory")

      const original =
        customProviderDefinition(boundary < 0 ? entries : entries.slice(0, boundary), effect.id) ?? effect.original

      if (props.mode === "edit") {
        const entry = customProviderEditedEntry({ ...effect.draft, models }, original, untrack(machine).savedList ?? {})

        return entry
      }

      const entry = customProviderPreparedEntry(
        {
          ...effect,
          draft: { ...effect.draft, models },
          original,
        },
        library,
        suggestions,
      )

      // Adding another connection or retrying a partial batch must not remove earlier models.
      const keep = Object.entries(original?.models ?? {}).filter(([id]) => visibility[id]?.visible !== false)

      return { ...entry, models: { ...Object.fromEntries(keep), ...entry.models } }
    }

    if (connectionOnly) {
      const state = untrack(machine)
      let credentialID = state.credentialID

      if (!credentialID) {
        const integrationID = props.integrationID ?? effect.id

        const beforeIntegration = state.credentialBefore
          ? undefined
          : await serverSdk.api.integration.get({ integrationID, location }, { signal: AbortSignal.timeout(15_000) })

        if (!current()) return

        if (!state.credentialBefore && !beforeIntegration?.data) throw new Error(language.t("common.requestFailed"))
        const before = state.credentialBefore ?? providerAccounts(beforeIntegration?.data).map((item) => item.id)
        const ids = new Set(before)

        if (!state.credentialBefore) {
          dispatch({ type: "credential.creating", attempt, ids: before })

          try {
            await serverSdk.api.integration.connect.key(
              {
                integrationID,
                location,
                key: effect.draft.apiKey.trim(),
                label: effect.draft.name.trim(),
              },
              { signal: AbortSignal.timeout(15_000) },
            )
          } catch (error) {
            const tag =
              Predicate.isObjectOrArray(error) && Predicate.hasProperty(error, "_tag") && Predicate.isString(error._tag)
                ? error._tag
                : undefined

            if (customProviderCredentialRejected({ status: errorStatus(error), tag }))
              dispatch({ type: "credential.rejected", attempt })
            dispatch({ type: "save.failed", attempt, stage: "key", error })

            return
          }

          if (!current()) {
            dispatch({ type: "save.failed", attempt, stage: "key", error: undefined })

            return
          }
        }

        const after = await serverSdk.api.integration.get(
          { integrationID, location },
          { signal: AbortSignal.timeout(15_000) },
        )

        if (!current()) {
          dispatch({ type: "save.failed", attempt, stage: "key", error: undefined })

          return
        }

        if (!after.data) throw new Error(language.t("common.requestFailed"))
        const added = providerAccounts(after.data).filter((item) => !ids.has(item.id))

        if (added.length !== 1) throw new Error(language.t("common.requestFailed"))
        credentialID = added[0].id
        dispatch({ type: "credential.created", attempt, credentialID })
      }

      const scoped = {
        model_credential: credentialID,
        model_reset: !untrack(machine).modelReset ? true : undefined,
        model_base_url: googleChoice ? effectiveBaseURL : !initial.preset ? effect.draft.baseURL.trim() : undefined,
      }

      await serverSdk.api.experimental.config.update(
        {
          experimental: { ...scoped, model_list: { [effect.id]: preset() } },
        },
        { signal: AbortSignal.timeout(15_000) },
      )

      if (!current()) {
        dispatch({ type: "save.succeeded", attempt })

        return
      }

      dispatch({ type: "credential.models.saved", attempt })

      await accountActions.refresh().catch(() => undefined)
      dispatch({ type: "save.succeeded", attempt })

      return
    }

    if (props.account) {
      const state = untrack(machine)

      const list = Object.fromEntries(
        Object.entries(
          customProviderModelListPatch(models, state.savedList ?? {}, props.definition ? effect.original : undefined),
        ),
      )

      const deleted = Object.fromEntries(
        [...new Set([...Object.keys(state.savedList ?? {}), ...Object.keys(effect.original?.models ?? {})])].flatMap(
          (id) => (!effect.draft.models.some((row) => row.id.trim() === id) ? [[id, null]] : []),
        ),
      )

      const definition = props.definition || effect.id === "google" ? effect.original : undefined

      const entry = definition || (effect.id === "google" && models.some((row) => row.googleEdited))
        ? customProviderEditedEntry(
            { ...effect.draft, name: definition?.name ?? effect.id, models },
            definition,
            state.savedList ?? {},
          )
        : undefined

      const experimental = effect.apiKey
        ? {
            key: effect.apiKey,
            baseURL: googleChoice ? effectiveBaseURL : definition ? effect.draft.baseURL.trim() : undefined,
          }
        : undefined

      const credentialID = untrack(machine).replacedCredentialID ?? props.account.id

      await serverSdk.api.credential.update(
        {
          credentialID,
          label: effect.draft.name.trim(),
          experimental,
        },
        { signal: AbortSignal.timeout(15_000) },
      )

      if (!current()) return
      await serverSdk.api.experimental.config.update(
        {
          providers: entry ? { [effect.id]: effect.id === "google" ? { ...customProviderDefinition(entries, effect.id), models: entry.models } : { ...entry, name: definition?.name, models: entry.models } } : undefined,
          experimental: {
            model_credential: credentialID,
            model_base_url: googleChoice ? effectiveBaseURL : definition ? effect.draft.baseURL.trim() : undefined,
            model_list: { [effect.id]: { ...list, ...deleted } },
          },
        },
        { signal: AbortSignal.timeout(15_000) },
      )

      if (!current()) return
      await accountActions.refresh().catch(() => undefined)
      dispatch({ type: "save.succeeded", attempt })

      return
    }

    const activeCredential = props.mode === "edit" && !initial.envMode ? untrack(machine).editCredentialID : undefined

    const currentCredential =
      props.mode === "edit" && !initial.envMode
        ? activeProviderAccount(integrations.list().find((item) => item.id === (props.integrationID ?? effect.id)))?.id
        : undefined

    if (props.mode === "edit" && !props.account && !initial.envMode && currentCredential !== activeCredential)
      throw new Error(language.t("common.requestFailed"))

    const envVar = initial.envMode ? effect.draft.envVar.trim() : undefined

    const existingProvider = initial.envMode ? customProviderDefinition(entries, effect.id) : undefined

    const envProvider = () => {
      const base = {
        ...existingProvider,
        env: envVar ? [envVar] : undefined,
      }

      if (props.mode !== "edit") return base

      const edited = customProviderEditedEntry(
        { ...effect.draft, models },
        existingProvider,
        untrack(machine).savedList ?? {},
      )

      const updated = edited.models

      return {
        ...base,
        models: Object.keys(updated).length ? updated : undefined,
      }
    }

    const googleProvider = () => {
      const existingGoogle = customProviderDefinition(entries, effect.id)

      return {
        ...existingGoogle,
        settings: {
          ...existingGoogle?.settings,
          baseURL: effectiveGoogleBaseURL(effect.draft),
        },
      }
    }

    if (!effect.connectionOnly)
      await serverSdk.api.experimental.config.update(
        {
          providers: initial.envMode
            ? {
                [effect.id]: envProvider(),
              }
            : googleChoice
              ? { [effect.id]: googleProvider() }
              : initial.preset
                ? undefined
                : { [effect.id]: custom() },
          experimental: {
            model_credential: activeCredential,
            model_list: {
              [effect.id]:
                props.mode === "edit"
                  ? Object.fromEntries(
                      Object.entries(
                        customProviderModelListPatch(models, untrack(machine).savedList ?? {}, effect.original),
                      ),
                    )
                  : initial.preset
                    ? preset()
                    : visibility,
            },
          },
        },
        { signal: AbortSignal.timeout(15_000) },
      )

    const success = async () => {
      if (current() && effect.draft.name.trim() !== (props.presetName ?? props.definition?.name))
        names.save(effect.id, effect.draft.name)

      // The picker selects from the refreshed catalog as soon as onSaved runs.
      await accountActions.refresh().catch(() => undefined)

      dispatch({ type: "save.succeeded", attempt })
    }

    if (!effect.apiKey) return success()
    await serverSdk.api.integration.connect
      .key(
        {
          integrationID: effect.id,
          location,
          key: effect.apiKey,
          label: connection().trim() || undefined,
        },
        { signal: AbortSignal.timeout(15_000) },
      )
      .then(success, (error) => dispatch({ type: "save.failed", attempt, stage: "key", error }))
  }

  if (props.mode !== "edit")
    void serverSdk.api.config.get(props.directory ? { location: { directory: props.directory } } : undefined).then(
      (entries) => {
        dispatch({ type: "library.loaded", library: parameterLibrary(entries) })
      },
      () => undefined,
    )

  createEffect(() => {
    const state = machine()

    if (
      props.mode !== "edit" ||
      !integrations.ready() ||
      state.status !== "editing" ||
      state.modelsLoaded ||
      state.modelsLoading ||
      state.issue
    )
      return

    dispatch({ type: "edit.loading" })
  })
  createEffect(() => {
    if (machine().connectionChecked || !integrations.ready()) return
    const integration = integrations.list().find((item) => item.id === (props.integrationID ?? props.providerID))
    dispatch({ type: "connection.detected", existing: !!activeProviderAccount(integration) })
  })

  createEffect(() => {
    if (!machine().connectionOnly) return
    props.onConnectionName?.(view().draft.name)
  })

  createEffect(() => {
    if (dialog.closing) dispatch({ type: "disposed" })
  })

  onCleanup(() => {
    dispatch({ type: "disposed" })

    if (untrack(machine).connectionOnly || untrack(machine).envMode || props.account) props.onBusyChange?.(false)
  })

  const protocols = createMemo<{ id: CustomProviderProtocol; label: string }[]>(() => [
    { id: "openai", label: language.t("settings.providers.custom.protocol.chatCompletions") },
    { id: "openai-responses", label: language.t("settings.providers.custom.protocol.responses") },
    { id: "anthropic", label: language.t("settings.providers.custom.protocol.anthropicMessages") },
    { id: "google", label: language.t("settings.providers.custom.protocol.googleGemini") },
  ])

  const googleEndpoints = createMemo<{ id: GoogleEndpointMode; label: string }[]>(() => [
    { id: "official", label: language.t("settings.providers.google.endpoint.official") },
    { id: "custom", label: language.t("settings.providers.google.endpoint.custom") },
  ])

  const error = (key: keyof CustomProviderFormErrors) => (
    <Show when={view().errors[key]}>
      {(message) => (
        <div role="alert" class="settings-custom-provider-error">
          {language.t(message())}
        </div>
      )}
    </Show>
  )

  const modelName = (index: number) => {
    const row = view().draft.models[index]

    return row?.id.trim() || row?.name.trim() || String(index + 1)
  }

  const modelPresent = (id: string) => {
    const fetch = view().fetch

    return fetch?.status === "ready" && fetch.added.includes(id)
  }

  const fetched = () => {
    const fetch = view().fetch

    return fetch?.status === "ready" ? fetch : undefined
  }

  const googleFetchReady = () => {
    const draft = view().draft
    const urlValid = draft.endpointMode === "official" || isRequestURL(draft.baseURL.trim())

    const keyReady =
      !!draft.apiKey.trim() || (!!props.account && isGoogleEndpointUnchanged(draft, machine().savedBaseURL))

    return urlValid && keyReady
  }

  const fetchReady = () =>
    !view().disabled &&
    (machine().googleEndpointChoice
      ? googleFetchReady()
      : (!props.account ||
          !props.definition ||
          view().draft.baseURL.trim() === initial.draft.baseURL ||
          !!view().draft.apiKey.trim()) &&
        (initial.envMode
          ? !!view().draft.envVar.trim()
          : initial.preset
            ? !!view().draft.apiKey.trim() || !!props.account
            : customProviderFetchReady(view().draft, initial.mode === "edit" ? initial.draft.baseURL : undefined)))

  const fetchTitle = () => {
    if (fetchReady()) return "settings.providers.custom.models.fetch"

    if (initial.envMode && !view().draft.envVar.trim()) return "settings.providers.custom.error.envRequired"

    if (machine().googleEndpointChoice) {
      if (view().draft.endpointMode === "custom" && !view().draft.baseURL.trim())
        return "settings.providerModels.urlRequired"

      if (view().draft.endpointMode === "custom" && !isRequestURL(view().draft.baseURL.trim()))
        return "settings.providers.custom.error.urlInvalid"

      return "settings.providers.custom.error.keyRequired"
    }

    if (!initial.preset && !view().draft.baseURL.trim()) return "settings.providerModels.urlRequired"

    if (!view().draft.apiKey.trim()) return "settings.providers.custom.error.keyRequired"

    return "settings.providers.custom.error.urlInvalid"
  }

  // Fetching starts from the form: the button loads while the request runs, and the fetched-model list opens only
  // once the models arrive. A failure reports outside the form, with its retry and re-login entries.
  const openModels = () => {
    dispatch({ type: "models.fetch.opened" })
  }

  return (
    <Show when={machine().connectionChecked}>
      <form
        class="settings-custom-provider-form"
        onSubmit={(event) => {
          event.preventDefault()

          if (view().draft.models.some((row) => protectedModels(view().draft.id.trim()).includes(row.id.trim()))) return

          dispatch({ type: "submitted" })
        }}
      >
        <DialogBody>
          <div class="settings-custom-provider-body" data-scrollable>
            <div class="settings-custom-provider-grid">
              <Field invalid={view().errors.name !== undefined}>
                <Field.Label>{language.t("settings.providers.custom.form.name.label")}</Field.Label>
                <TextInput
                  class="!w-full"
                  appearance="large"
                  value={view().draft.name}
                  placeholder={language.t("settings.providers.custom.name.placeholder")}
                  disabled={view().disabled || (machine().connectionOnly && !!machine().credentialBefore)}
                  invalid={view().errors.name !== undefined}
                  autocomplete="off"
                  spellcheck={false}
                  onInput={(event) =>
                    dispatch({ type: "field.changed", field: "name", value: event.currentTarget.value })
                  }
                />
                {error("name")}
              </Field>

              <Show when={!initial.preset}>
                <div class="settings-custom-provider-field">
                  <span class="settings-custom-provider-label">
                    {language.t("settings.providers.custom.form.protocol.label")}
                  </span>
                  <Select
                    class="!w-full"
                    appearance="large"
                    options={protocols()}
                    current={protocols().find((option) => option.id === view().draft.protocol)}
                    value={(option) => option.id}
                    label={(option) => option.label}
                    aria-label={language.t("settings.providers.custom.form.protocol.label")}
                    disabled={
                      view().disabled ||
                      machine().connectionOnly ||
                      (!!props.account &&
                        (props.account.method !== "key" ||
                          integrations.list().find((item) => item.id === (props.integrationID ?? props.providerID))
                            ?.connections.length !== 1))
                    }
                    onSelect={(option) => option && dispatch({ type: "protocol.changed", protocol: option.id })}
                  />
                </div>

                <Field invalid={view().errors.baseURL !== undefined}>
                  <Field.Label>{language.t("settings.providers.custom.url.label")}</Field.Label>
                  <TextInput
                    class="!w-full"
                    appearance="large"
                    value={view().draft.baseURL}
                    placeholder={language.t("settings.providers.custom.url.placeholder")}
                    disabled={view().disabled || (!!props.account && props.account.method !== "key")}
                    invalid={view().errors.baseURL !== undefined}
                    autocomplete="off"
                    spellcheck={false}
                    onInput={(event) =>
                      dispatch({ type: "field.changed", field: "baseURL", value: event.currentTarget.value })
                    }
                  />
                  {error("baseURL")}
                </Field>
              </Show>

              <Show when={machine().googleEndpointChoice}>
                <div class="settings-custom-provider-field">
                  <span class="settings-custom-provider-label">
                    {language.t("settings.providers.google.endpoint.label")}
                  </span>
                  <Select
                    class="!w-full"
                    appearance="large"
                    options={googleEndpoints()}
                    current={googleEndpoints().find((option) => option.id === view().draft.endpointMode)}
                    value={(option) => option.id}
                    label={(option) => option.label}
                    aria-label={language.t("settings.providers.google.endpoint.label")}
                    disabled={view().disabled}
                    onSelect={(option) => option && dispatch({ type: "endpoint.changed", mode: option.id })}
                  />
                </div>

                <Show when={view().draft.endpointMode === "custom"}>
                  <Field invalid={view().errors.baseURL !== undefined}>
                    <Field.Label>{language.t("settings.providers.custom.url.label")}</Field.Label>
                    <TextInput
                      class="!w-full"
                      appearance="large"
                      value={view().draft.baseURL}
                      placeholder={GOOGLE_OFFICIAL_BASE_URL}
                      disabled={view().disabled}
                      invalid={view().errors.baseURL !== undefined}
                      autocomplete="off"
                      spellcheck={false}
                      onInput={(event) =>
                        dispatch({ type: "field.changed", field: "baseURL", value: event.currentTarget.value })
                      }
                    />
                    {error("baseURL")}
                  </Field>
                </Show>
              </Show>

              <Show when={initial.envMode}>
                <Field invalid={view().errors.envVar !== undefined}>
                  <Field.Label>{language.t("settings.providers.custom.env.label")}</Field.Label>
                  <TextInput
                    class="!w-full"
                    appearance="large"
                    value={view().draft.envVar}
                    placeholder={language.t("settings.providers.custom.env.placeholder")}
                    disabled={view().disabled}
                    invalid={view().errors.envVar !== undefined}
                    autocomplete="off"
                    spellcheck={false}
                    onInput={(event) =>
                      dispatch({ type: "field.changed", field: "envVar", value: event.currentTarget.value })
                    }
                  />
                  <Field.Suffix>{language.t("settings.providers.custom.env.description")}</Field.Suffix>
                  {error("envVar")}
                </Field>
              </Show>

              <Show when={!initial.envMode && (!props.account || props.account.method === "key")}>
                <Field invalid={view().errors.apiKey !== undefined}>
                  <Field.Label>{language.t("settings.providers.custom.key.label")}</Field.Label>
                  <TextInput
                    class="!w-full"
                    appearance="large"
                    type="password"
                    value={view().draft.apiKey}
                    placeholder={language.t(
                      props.mode === "add"
                        ? "provider.connect.apiKey.placeholder"
                        : "settings.providers.custom.key.placeholder",
                    )}
                    disabled={view().disabled || (machine().connectionOnly && !!machine().credentialBefore)}
                    invalid={view().errors.apiKey !== undefined}
                    autocomplete="off"
                    spellcheck={false}
                    onInput={(event) =>
                      dispatch({ type: "field.changed", field: "apiKey", value: event.currentTarget.value })
                    }
                  />
                  <Field.Suffix>{language.t("settings.providers.custom.key.description")}</Field.Suffix>
                  {error("apiKey")}
                </Field>
              </Show>
            </div>

            <Show when={!props.account && !machine().connectionOnly && view().draft.apiKey.trim()}>
              <Field>
                <Field.Label>{language.t("settings.providers.account.name")}</Field.Label>
                <TextInput
                  class="!w-full"
                  autocomplete="off"
                  dir="auto"
                  maxLength={64}
                  value={connection()}
                  disabled={view().disabled || view().stored}
                  onInput={(event) => setConnection(event.currentTarget.value)}
                />
              </Field>
            </Show>

            <div class="settings-custom-provider-field">
              <div class="flex w-full items-center justify-between gap-2">
                <span class="settings-custom-provider-label">
                  {language.t("settings.providers.custom.models.label")}
                </span>
                <Button
                  variant={view().fetch?.status === "loading" ? "loading" : "neutral"}
                  size="small"
                  icon={view().fetch?.status === "loading" ? undefined : "refresh"}
                  class="settings-provider-fetch"
                  disabled={!fetchReady()}
                  title={language.t(fetchTitle())}
                  onClick={openModels}
                >
                  <Show when={view().fetch?.status === "loading"}>
                    <Loader class="size-4 shrink-0" />
                  </Show>
                  {language.t("settings.providers.custom.models.fetch")}
                </Button>
              </div>

              <Index each={view().draft.models}>
                {(row, index) => (
                  <div class="settings-custom-provider-model-row">
                    <div class="settings-custom-provider-model-fields">
                      <div class="settings-custom-provider-config-field">
                        <span>{language.t("settings.providers.custom.models.id.placeholder")}</span>
                        <TextInput
                          class="!w-full"
                          appearance="large"
                          value={row().id}
                          placeholder={language.t("settings.providers.custom.models.id.placeholder")}
                          aria-label={language.t("settings.providers.custom.models.id.placeholder")}
                          disabled={view().disabled}
                          invalid={view().rowErrors[index] !== undefined}
                          autocomplete="off"
                          spellcheck={false}
                          onInput={(event) =>
                            dispatch({
                              type: "model.changed",
                              index,
                              field: "id",
                              value: event.currentTarget.value,
                            })
                          }
                        />
                      </div>
                      <div class="settings-custom-provider-config-field">
                        <span>{language.t("settings.providers.custom.models.name.placeholder")}</span>
                        <TextInput
                          class="!w-full"
                          appearance="large"
                          value={row().name}
                          placeholder={language.t("settings.providers.custom.models.name.placeholder")}
                          aria-label={language.t("settings.providers.custom.models.name.placeholder")}
                          disabled={view().disabled}
                          autocomplete="off"
                          spellcheck={false}
                          onInput={(event) =>
                            dispatch({
                              type: "model.changed",
                              index,
                              field: "name",
                              value: event.currentTarget.value,
                            })
                          }
                        />
                      </div>
                      <IconButton
                        variant="ghost-muted"
                        size="large"
                        class="shrink-0"
                        icon={<Icon name="trash" />}
                        aria-label={language.t("settings.providers.custom.models.remove", { model: modelName(index) })}
                        disabled={view().disabled}
                        onClick={() => {
                          if (
                            !props.account ||
                            (!machine().savedList?.[row().id.trim()] && !initial.original?.models?.[row().id.trim()])
                          ) {
                            dispatch({ type: "model.removed", index })

                            return
                          }

                          void dialog.push(() => (
                            <ConfirmModelDelete
                              name={modelName(index)}
                              onConfirm={() => dispatch({ type: "model.removed", index })}
                            />
                          ))
                        }}
                      />
                    </div>
                    <Show when={props.providerID === "google"}>
                      <label>
                        {language.t("settings.providers.custom.models.google.protocol")}
                        <select value={row().googleProtocol ?? "auto"} disabled={view().disabled} onChange={(event) => { const protocol = event.currentTarget.value;

                            if (protocol === "auto" || protocol === "generate" || protocol === "interactions") dispatch({ type: "model.google.changed", index, protocol }) }}>
                          <option value="auto">{language.t("settings.providers.custom.models.google.auto")}</option>
                          <option value="generate">GenerateContent</option>
                          <option value="interactions">Interactions</option>
                        </select>
                      </label>
                      <Show when={initial.envMode}>
                        <label>
                          {language.t("settings.providers.custom.models.google.baseURL")}
                          <TextInput aria-label={language.t("settings.providers.custom.models.google.baseURL")} value={row().googleBaseURL ?? ""} disabled={view().disabled} onInput={(event) => dispatch({ type: "model.google.changed", index, baseURL: event.currentTarget.value })} />
                          {error("baseURL")}
                        </label>
                      </Show>
                      <Show when={row().googleProtocol === "generate"}>
                        <label>
                          <input type="checkbox" checked={row().googleVersion ?? false} disabled={view().disabled} onChange={(event) => dispatch({ type: "model.google.changed", index, version: event.currentTarget.checked })} />
                          {language.t("settings.providers.custom.models.google.version")}
                        </label>
                      </Show>
                    </Show>
                    <div class="settings-custom-provider-context">
                      <ModelContextSlider
                        value={
                          props.mode === "edit" &&
                          !initial.preset &&
                          !row().manualFields.includes("context") &&
                          initial.original?.models?.[row().id.trim()] &&
                          machine().savedList?.[row().id.trim()]?.parameters?.context !== undefined
                            ? String(machine().savedList?.[row().id.trim()]?.parameters?.context)
                            : row().context
                        }
                        label={language.t("settings.providers.custom.models.context.aria", { model: modelName(index) })}
                        disabled={view().disabled}
                        onInput={(value) => dispatch({ type: "model.changed", index, field: "context", value })}
                      />
                    </div>
                    <div
                      class="settings-custom-provider-levels"
                      role="group"
                      aria-label={language.t("settings.providers.custom.models.thinking.aria", {
                        model: modelName(index),
                      })}
                    >
                      <span>{language.t("settings.providers.custom.models.thinking.label")}</span>
                      <Index each={CUSTOM_PROVIDER_THINKING_LEVELS.filter((level) => level !== "none")}>
                        {(level) => (
                          <label>
                            <input
                              type="checkbox"
                              class="size-3.5"
                              value={level()}
                              checked={row().levels.includes(level())}
                              disabled={view().disabled}
                              onChange={() => dispatch({ type: "model.level.toggled", index, level: level() })}
                            />
                            {language.t(THINKING_LABEL[level()])}
                          </label>
                        )}
                      </Index>
                    </div>
                    <Show when={view().rowErrors[index]}>
                      {(message) => (
                        <div role="alert" class="settings-custom-provider-error">
                          {language.t(message())}
                        </div>
                      )}
                    </Show>
                  </div>
                )}
              </Index>

              <Button
                variant="ghost-muted"
                size="normal"
                icon="plus"
                class="settings-provider-add-model"
                disabled={view().disabled}
                onClick={() => dispatch({ type: "model.added" })}
              >
                {language.t("settings.providers.custom.models.add")}
              </Button>
            </div>

            <Show when={view().requestError}>
              {(cause) => (
                <div role="alert" class="settings-custom-provider-error">
                  {formatServerError(cause(), language.t)}
                </div>
              )}
            </Show>
            <Show
              when={props.mode === "edit" && !machine().modelsLoaded && !machine().modelsLoading && view().requestError}
            >
              <Button type="button" variant="neutral" onClick={() => dispatch({ type: "edit.loading" })}>
                {language.t("common.retry")}
              </Button>
            </Show>
          </div>
        </DialogBody>
        <DialogFooter>
          <Show when={props.onCancel}>
            <Button type="button" variant="neutral" disabled={view().busy} onClick={props.onCancel}>
              {language.t("common.cancel")}
            </Button>
          </Show>
          <Button
            type="submit"
            variant="contrast"
            disabled={
              view().disabled ||
              view().draft.models.some(
                (row) =>
                  !isValidContext(row.context) || protectedModels(view().draft.id.trim()).includes(row.id.trim()),
              )
            }
            aria-busy={view().busy}
          >
            {language.t(props.mode === "add" ? "settings.providerModels.submit" : "common.save")}
          </Button>
        </DialogFooter>
      </form>
    </Show>
  )
}
