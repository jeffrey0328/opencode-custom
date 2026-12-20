import { Button } from "@opencode/ui/button"
import { Field } from "@opencode/ui/field"
import { Loader } from "@opencode/ui/loader"
import { TextInput } from "@opencode/ui/text-input"
import { createSignal, For, onCleanup, Show, untrack } from "solid-js"
import { createProviderDialogController } from "@/providers/connect/controller"
import { ProviderSteps } from "@/providers/connect/dialog"
import type { useModels } from "@/providers/models/models"
import type { ConfigEntry } from "@opencode/client/promise"
import { useIntegrations } from "@/providers/catalog/integrations"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { formatServerError } from "@/runtime/server/errors"
import { providerAccounts, type ProviderAccount } from "./accounts"
import {
  transitionConnectionSetup,
  type ConnectionSetupEvent,
  type ConnectionSetupState,
} from "./connection-form-machine"
import { CustomProviderForm } from "./custom-form"
import type { CustomProviderInfo } from "./custom"
import { connectionDefinition, customProviderDefinition, customProviderIDs } from "./custom"

export function EditConnectionForm(props: {
  directory?: string
  integrationID: string
  providerID: string
  entries: readonly ConfigEntry[]
  catalog: ReturnType<ReturnType<typeof useModels>["listed"]>
  name: string
  onCancel: () => void
  onSaved: () => void
} & ({ account: ProviderAccount; env?: never } | { env: string; account?: never })) {
  const language = useLanguage()
  const [busy, setBusy] = createSignal(false)

  return (
    <>
      <Button
        variant="ghost-muted"
        size="normal"
        icon="chevron-left"
        class="settings-provider-back"
        autofocus
        disabled={busy()}
        onClick={props.onCancel}
      >
        {props.name}
      </Button>
      <div class="settings-section">
        <h3 class="settings-tab-title">{language.t("common.edit")}</h3>
        <CustomProviderForm
          directory={props.directory}
          mode="edit"
          providerID={props.providerID}
          integrationID={props.integrationID}
          definition={props.env !== undefined ? customProviderDefinition(props.entries, props.providerID) : customProviderIDs(props.entries).includes(props.providerID) ? connectionDefinition(props.entries, props.providerID, props.account.id) : undefined}
          account={props.account}
          envMode={props.env !== undefined}
          defaultEnv={props.env}
          catalog={props.catalog}
          presetName={props.account?.label ?? props.name}
          onBusyChange={setBusy}
          onCancel={props.onCancel}
          onSaved={props.onSaved}
        />
      </div>
    </>
  )
}

export function ConnectionForm(props: {
  directory?: string
  integrationID: string
  providerID: string
  definition?: CustomProviderInfo
  name: string
  onCancel: () => void
  onConnected: () => void
}) {
  const language = useLanguage()
  const sdk = useServerSDK()
  const integrations = useIntegrations(() => props.directory)
  const [name, setName] = createSignal("")
  const [keyBusy, setKeyBusy] = createSignal(false)
  const initial = { status: "loading" } as const
  const [setup, setSetup] = createSignal<ConnectionSetupState>(initial)
  const location = props.directory ? { directory: props.directory } : undefined
  const abort = new AbortController()

  const dispatch = (event: ConnectionSetupEvent) => {
    const state = untrack(setup)
    const next = transitionConnectionSetup(state, event)

    if (next === state) return
    setSetup(next)

    if (next.status === "done") return props.onConnected()

    if (next.status === "loading" || next.status === "identifying" || next.status === "saving") run(next)
  }

  const run = (state: Extract<ConnectionSetupState, { status: "loading" | "identifying" | "saving" }>) => {
    const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(15_000)])

    const task = async () => {
      if (state.status === "saving") {
        await sdk.api.experimental.config.update(
          {
            experimental: {
              model_credential: state.credentialID,
              model_reset: true,
              model_list: { [props.providerID]: {} },
            },
          },
          { signal },
        )

        return { type: "saved" as const }
      }

      const known =
        state.status === "loading"
          ? providerAccounts(integrations.list().find((item) => item.id === props.integrationID)).map((item) => item.id)
          : state.before

      const response = await sdk.api.integration.get({ integrationID: props.integrationID, location }, { signal })
      const accounts = providerAccounts(response.data)

      if (state.status === "loading")
        return { type: "loaded" as const, before: [...new Set([...known, ...accounts.map((item) => item.id)])] }
      const added = accounts.filter((item) => !known.includes(item.id))

      if (added.length !== 1) throw new Error(language.t("common.requestFailed"))

      return { type: "identified" as const, credentialID: added[0].id }
    }

    void task().then(
      (event) => {
        if (untrack(setup) === state) dispatch(event)
      },
      (error) => {
        if (untrack(setup) === state) dispatch({ type: "failed", error })
      },
    )
  }

  run(initial)
  onCleanup(() => {
    abort.abort()
    dispatch({ type: "disposed" })
  })

  const controller = createProviderDialogController({
    directory: props.directory,
    embedded: true,
    connectionOnly: true,
    standalone: true,
    accounts: false,
    selected: () => props.integrationID,
    onSelect: () => undefined,
    connectionName: () => name().trim() || undefined,
    onConnected: () => dispatch({ type: "connected" }),
  })

  const connect = () => controller.view().connect
  const keyIndex = () => connect()?.methods.findIndex((method) => method.type === "key") ?? -1

  const keyScreen = () => (connect()?.screen === "methods" && keyIndex() >= 0) || connect()?.screen === "key"

  const busy = () =>
    keyBusy() ||
    setup().status === "identifying" ||
    setup().status === "saving" ||
    connect()?.status === "starting" ||
    (connect()?.submitting ?? false)

  const setupError = () => {
    const state = setup()

    return state.status === "failed" ? state.error : undefined
  }

  return (
    <>
      <Button
        variant="ghost-muted"
        size="normal"
        icon="chevron-left"
        class="settings-provider-back"
        disabled={busy()}
        onClick={props.onCancel}
      >
        {props.name}
      </Button>
      <div class="settings-section">
        <h3 class="settings-tab-title">{language.t("settings.modelVerification.addConnection")}</h3>
        <Show when={setup().status === "loading" || setup().status === "identifying" || setup().status === "saving"}>
          <div role="status">
            <Loader class="size-4" /> {language.t("common.loading")}
          </div>
        </Show>
        <Show
          when={keyScreen()}
          fallback={
            <>
              <Show when={setup().status === "ready"}>
                <div class="settings-custom-provider-form">
                  <Field>
                    <Field.Label>{language.t("settings.providers.account.name")}</Field.Label>
                    <TextInput
                      class="!w-full"
                      appearance="large"
                      autocomplete="off"
                      dir="auto"
                      maxLength={64}
                      value={name()}
                      disabled={busy() || (!!connect() && !connect()?.canName)}
                      onInput={(event) => setName(event.currentTarget.value)}
                    />
                  </Field>
                </div>
                <ProviderSteps provider={props.integrationID} controller={controller} />
              </Show>
              <div class="model-library-actions">
                <Button type="button" variant="neutral" disabled={busy()} onClick={props.onCancel}>
                  {language.t("common.cancel")}
                </Button>
              </div>
            </>
          }
        >
          <CustomProviderForm
            directory={props.directory}
            mode="add"
            connectionOnly
            providerID={props.providerID}
            integrationID={props.integrationID}
            definition={props.definition}
            presetName={props.name}
            onConnectionName={setName}
            onBusyChange={setKeyBusy}
            onCancel={props.onCancel}
            onSaved={props.onConnected}
          />
          <For each={connect()?.methods}>
            {(method, index) => (
              <Show when={method.type !== "key"}>
                <Button
                  variant="neutral"
                  disabled={busy() || setup().status !== "ready"}
                  onClick={() => controller.input({ type: "method.selected", index: index() })}
                >
                  {method.label}
                </Button>
              </Show>
            )}
          </For>
        </Show>
        <Show when={setupError()}>
          {(error) => (
            <div role="alert" class="settings-custom-provider-error">
              {formatServerError(error(), language.t)}
              <Button variant="neutral" size="small" onClick={() => dispatch({ type: "retry" })}>
                {language.t("common.retry")}
              </Button>
            </div>
          )}
        </Show>
      </div>
    </>
  )
}
