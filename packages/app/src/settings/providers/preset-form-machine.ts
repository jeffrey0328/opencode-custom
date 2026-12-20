import type { ProviderConnectMethod } from "@/providers/connect/machine"

export type PresetSetupMethod =
  | (ProviderConnectMethod & { readonly integrationID?: string })
  | {
      readonly type: "env"
      readonly names: readonly string[]
      readonly label?: string
      readonly integrationID?: string
    }

export type PresetSetupState =
  | { readonly status: "choosing"; readonly methods: readonly PresetSetupMethod[] }
  | { readonly status: "key"; readonly methods: readonly PresetSetupMethod[] }
  | { readonly status: "env"; readonly methods: readonly PresetSetupMethod[] }
  | { readonly status: "sign-in"; readonly methods: readonly PresetSetupMethod[]; readonly index: number }
  | { readonly status: "done" }

export type PresetSetupEvent =
  | { readonly type: "method.selected"; readonly index: number }
  | { readonly type: "back" }
  | { readonly type: "connected" }

export type PresetSetupChoice = {
  readonly kind: "login" | "key" | "env" | "legacy"
  readonly index: number
  readonly method: PresetSetupMethod
}

// A legacy sign-in stays available as a secondary option, while the current sign-in leads the list.
function isLegacySignIn(method: PresetSetupMethod) {
  if (method.type === "key" || method.type === "env") return false

  return method.label.toLowerCase().includes("legacy") || method.id.toLowerCase().includes("legacy")
}

/** The methods in the order the choice screen shows: sign-ins, the API key, environment variable, then legacy sign-ins. */
export function presetSetupChoices(methods: readonly PresetSetupMethod[]): readonly PresetSetupChoice[] {
  const logins: PresetSetupChoice[] = []
  const keys: PresetSetupChoice[] = []
  const envs: PresetSetupChoice[] = []
  const legacy: PresetSetupChoice[] = []

  methods.forEach((method, index) => {
    if (method.type === "key") keys.push({ kind: "key", index, method })
    else if (method.type === "env") envs.push({ kind: "env", index, method })
    else if (isLegacySignIn(method)) legacy.push({ kind: "legacy", index, method })
    else logins.push({ kind: "login", index, method })
  })

  return [...logins, ...keys, ...envs, ...legacy]
}

export function createPresetSetupState(methods: readonly PresetSetupMethod[]): PresetSetupState {
  const single = methods.length === 1 ? methods[0] : undefined

  if (!single) return { status: "choosing", methods }

  if (single.type === "key") return { status: "key", methods }

  if (single.type === "env") return { status: "env", methods }

  return { status: "sign-in", methods, index: 0 }
}

export function transitionPresetSetup(state: PresetSetupState, event: PresetSetupEvent): PresetSetupState {
  if (state.status === "done") return state

  if (event.type === "connected") return state.status === "sign-in" ? { status: "done" } : state

  if (event.type === "back") {
    if (state.status === "choosing" || state.methods.length <= 1) return state

    return { status: "choosing", methods: state.methods }
  }

  if (state.status !== "choosing") return state

  const method = state.methods[event.index]

  if (!method) return state

  if (method.type === "key") return { status: "key", methods: state.methods }

  if (method.type === "env") return { status: "env", methods: state.methods }

  return { status: "sign-in", methods: state.methods, index: event.index }
}

export type PresetSetupView = {
  readonly status: PresetSetupState["status"]
  readonly choices: readonly PresetSetupChoice[]
  readonly primary: readonly PresetSetupChoice[]
  readonly legacy: readonly PresetSetupChoice[]
  readonly method: PresetSetupMethod | undefined
  readonly methodIndex: number | undefined
  readonly canGoBack: boolean
}

const noChoices: readonly PresetSetupChoice[] = []

export function selectPresetSetupView(state: PresetSetupState): PresetSetupView {
  if (state.status === "done")
    return {
      status: state.status,
      choices: noChoices,
      primary: noChoices,
      legacy: noChoices,
      method: undefined,
      methodIndex: undefined,
      canGoBack: false,
    }

  if (state.status === "sign-in")
    return {
      status: state.status,
      choices: noChoices,
      primary: noChoices,
      legacy: noChoices,
      method: state.methods[state.index],
      methodIndex: state.index,
      canGoBack: state.methods.length > 1,
    }

  if (state.status === "key" || state.status === "env")
    return {
      status: state.status,
      choices: noChoices,
      primary: noChoices,
      legacy: noChoices,
      method: undefined,
      methodIndex: undefined,
      canGoBack: state.methods.length > 1,
    }

  const choices = presetSetupChoices(state.methods)

  return {
    status: state.status,
    choices,
    primary: choices.filter((choice) => choice.kind !== "legacy"),
    legacy: choices.filter((choice) => choice.kind === "legacy"),
    method: undefined,
    methodIndex: undefined,
    canGoBack: false,
  }
}
