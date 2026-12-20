import { Button } from "@opencode/ui/button"
import { DialogBody } from "@opencode/ui/dialog"
import { Icon } from "@opencode/ui/icon"
import { Loader } from "@opencode/ui/loader"
import { createEffect, createMemo, createSignal, For, Match, Show, Switch } from "solid-js"
import { createProviderDialogController } from "@/providers/connect/controller"
import {
  ProviderSteps,
  providerConnectMethodIcon,
  providerConnectMethodLabel,
} from "@/providers/connect/dialog"
import { CLAUDE_AGENT_INTEGRATION } from "@/providers/connect/dialog-machine"
import { connectMethods, type ProviderConnectMethod } from "@/providers/connect/machine"
import { useIntegrations } from "@/providers/catalog/integrations"
import { useProviderNames } from "@/providers/names"
import { useLanguage } from "@/runtime/i18n/language"
import { CustomProviderForm } from "./custom-form"
import {
  createPresetSetupState,
  selectPresetSetupView,
  transitionPresetSetup,
  type PresetSetupChoice,
  type PresetSetupEvent,
  type PresetSetupMethod,
  type PresetSetupState,
} from "./preset-form-machine"

const GOOGLE_AI_PLAN_INTEGRATION = "google-ai-plan"

/**
 * Adds a preset provider by signing in to a subscription, entering an API key, or connecting via an environment
 * variable. A provider with a single method goes straight to it; a provider with several methods lets the person
 * choose, and a sign-in reuses the connect dialog's steps inside this form.
 */
export function PresetProviderForm(props: {
  directory?: string
  providerID: string
  onConnected: (providerID: string) => void
  onCancel?: () => void
}) {
  const integrations = useIntegrations(() => props.directory)
  const names = useProviderNames()
  const service = () => integrations.list().find((item) => item.id === props.providerID)

  const googlePlan = () =>
    props.providerID === "google"
      ? integrations.list().find((item) => item.id === GOOGLE_AI_PLAN_INTEGRATION)
      : undefined

  const name = () => names.label(props.providerID, service()?.name ?? props.providerID)

  const envNames = () => {
    const integration = service()

    if (!integration) return []

    return [
      ...new Set([
        ...integration.connections.flatMap((connection) => (connection.type === "env" ? [connection.name] : [])),
        ...integration.methods.flatMap((method) => (method.type === "env" ? method.names : [])),
      ]),
    ]
  }

  const methods = (): readonly PresetSetupMethod[] => {
    const integration = service()

    if (!integration) return []

    const plan = googlePlan()

    const planMethods: PresetSetupMethod[] = plan
      ? connectMethods(plan).map((method) => ({ ...method, integrationID: GOOGLE_AI_PLAN_INTEGRATION }))
      : []

    const base: PresetSetupMethod[] = connectMethods(integration)
    const env = envNames()
    const envMethod: PresetSetupMethod[] = env.length > 0 ? [{ type: "env", names: env }] : []

    return [...planMethods, ...base, ...envMethod]
  }

  return (
    <Show
      when={service()}
      fallback={
        <CustomProviderForm
          directory={props.directory}
          mode="add"
          providerID={props.providerID}
          presetName={name()}
          onCancel={props.onCancel}
          onSaved={props.onConnected}
        />
      }
    >
      <PresetSetup
        directory={props.directory}
        providerID={props.providerID}
        name={name()}
        methods={methods()}
        defaultEnv={envNames()[0]}
        onConnected={props.onConnected}
        onCancel={props.onCancel}
      />
    </Show>
  )
}

function PresetSetup(props: {
  directory?: string
  providerID: string
  name: string
  methods: readonly PresetSetupMethod[]
  defaultEnv?: string
  onConnected: (providerID: string) => void
  onCancel?: () => void
}) {
  const [state, setState] = createSignal<PresetSetupState>(createPresetSetupState(props.methods))
  const view = createMemo(() => selectPresetSetupView(state()))

  const dispatch = (event: PresetSetupEvent) => setState((current) => transitionPresetSetup(current, event))

  const back = () => {
    const current = state()

    if (current.status === "choosing" || current.status === "done" || current.methods.length <= 1) {
      props.onCancel?.()

      return
    }

    dispatch({ type: "back" })
  }

  const signInMethod = () => {
    const current = view()

    return current.status === "sign-in" && current.method && current.method.type !== "env" ? current.method : undefined
  }

  const signInIntegrationID = () => signInMethod()?.integrationID ?? props.providerID

  const connected = () => {
    const targetID = signInIntegrationID()
    dispatch({ type: "connected" })
    props.onConnected(targetID)
  }

  return (
    <Switch>
      <Match when={view().status === "key"}>
        <CustomProviderForm
          directory={props.directory}
          mode="add"
          providerID={props.providerID}
          presetName={props.name}
          onCancel={back}
          onSaved={props.onConnected}
        />
      </Match>
      <Match when={view().status === "env"}>
        <CustomProviderForm
          directory={props.directory}
          mode="add"
          providerID={props.providerID}
          presetName={props.name}
          envMode
          defaultEnv={props.defaultEnv}
          onCancel={back}
          onSaved={props.onConnected}
        />
      </Match>
      <Match when={signInMethod()}>
        {(method) => (
          <PresetSignIn
            directory={props.directory}
            providerID={method().integrationID ?? props.providerID}
            name={props.name}
            method={method()}
            onBack={back}
            onConnected={connected}
          />
        )}
      </Match>
      <Match when={view().status === "choosing"}>
        <PresetMethodChoice
          name={props.name}
          primary={view().primary}
          legacy={view().legacy}
          onBack={props.onCancel}
          onSelect={(index) => dispatch({ type: "method.selected", index })}
        />
      </Match>
    </Switch>
  )
}

function PresetMethodChoice(props: {
  name: string
  primary: readonly PresetSetupChoice[]
  legacy: readonly PresetSetupChoice[]
  onSelect: (index: number) => void
  onBack?: () => void
}) {
  const language = useLanguage()

  return (
    <>
      <Show when={props.onBack}>
        <Button
          variant="ghost-muted"
          size="normal"
          icon="chevron-left"
          class="settings-provider-back"
          onClick={() => props.onBack?.()}
        >
          {props.name}
        </Button>
      </Show>
      <DialogBody class="min-h-0 flex-1 overflow-y-auto">
        <div data-component="preset-provider-methods" class="flex flex-col gap-1 px-4 py-2">
          <p class="pb-2 text-[13px] font-[440] leading-5 tracking-[-0.04px] text-v2-text-text-muted">
            {language.t("provider.connect.methods.description", { provider: props.name })}
          </p>
          <Show
            when={props.primary.length > 0}
            fallback={
              <div class="settings-provider-empty">{language.t("settings.providers.connect.unavailable")}</div>
            }
          >
            <For each={props.primary}>
              {(choice) => <PresetMethodRow choice={choice} onSelect={() => props.onSelect(choice.index)} />}
            </For>
          </Show>
          <Show when={props.legacy.length > 0}>
            <div class="mt-2 flex flex-col gap-1 border-t border-v2-border-border-muted pt-2">
              <span class="px-2 text-[12px] font-[440] leading-[18px] tracking-[0.05px] text-v2-text-text-faint">
                {language.t("settings.providers.connect.otherMethods")}
              </span>
              <For each={props.legacy}>
                {(choice) => (
                  <PresetMethodRow choice={choice} muted onSelect={() => props.onSelect(choice.index)} />
                )}
              </For>
            </div>
          </Show>
        </div>
      </DialogBody>
    </>
  )
}

function PresetMethodRow(props: { choice: PresetSetupChoice; muted?: boolean; onSelect: () => void }) {
  const language = useLanguage()

  const icon = () =>
    props.choice.method.type === "env" ? "terminal" : providerConnectMethodIcon(props.choice.method.type)

  const label = () =>
    props.choice.method.type === "env"
      ? language.t("provider.connect.method.env")
      : providerConnectMethodLabel(language, props.choice.method)

  return (
    <button
      type="button"
      data-action="preset-provider-method"
      class="group flex min-h-8 w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] leading-5 tracking-[-0.04px] hover:bg-v2-overlay-simple-overlay-hover focus-visible:-outline-offset-2"
      onClick={props.onSelect}
    >
      <Icon name={icon()} class="shrink-0 text-v2-icon-icon-muted" />
      <span
        class="min-w-0 flex-1 truncate font-[530]"
        classList={{
          "text-v2-text-text-base": !props.muted,
          "text-v2-text-text-muted": !!props.muted,
        }}
      >
        {label()}
      </span>
      <Icon
        name="chevron-right"
        class="shrink-0 text-v2-icon-icon-muted opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
      />
    </button>
  )
}

function PresetSignIn(props: {
  directory?: string
  providerID: string
  name: string
  method: ProviderConnectMethod
  onBack: () => void
  onConnected: () => void
}) {
  const language = useLanguage()

  const controller = createProviderDialogController({
    directory: props.directory,
    embedded: true,
    connectionOnly: true,
    standalone: true,
    accounts: false,
    selected: () => props.providerID,
    onSelect: () => undefined,
    onConnected: props.onConnected,
  })

  // Claude Agent has its own setup step instead of a sign-in method list.
  const [ready, setReady] = createSignal(props.providerID === CLAUDE_AGENT_INTEGRATION)

  createEffect(() => {
    if (ready()) return
    const connect = controller.view().connect

    if (!connect) return

    if (connect.screen === "methods") {
      const index = connect.methods.findIndex((candidate) => sameMethod(candidate, props.method))

      setReady(true)

      if (index >= 0) controller.input({ type: "method.selected", index })

      return
    }

    if (connect.status !== "loading") setReady(true)
  })

  return (
    <>
      <Button
        variant="ghost-muted"
        size="normal"
        icon="chevron-left"
        class="settings-provider-back"
        onClick={props.onBack}
      >
        {props.name}
      </Button>
      <Show
        when={ready()}
        fallback={
          <div
            role="status"
            class="flex items-center gap-2 px-4 py-2 text-[13px] font-[440] leading-5 tracking-[-0.04px] text-v2-text-text-muted"
          >
            <Loader class="size-4 shrink-0" />
            {language.t("common.loading")}
          </div>
        }
      >
        <ProviderSteps provider={props.providerID} controller={controller} />
      </Show>
    </>
  )
}

function sameMethod(a: ProviderConnectMethod, b: ProviderConnectMethod) {
  if (a.type === "key" || b.type === "key") return a.type === b.type

  return a.type === b.type && a.id === b.id
}
