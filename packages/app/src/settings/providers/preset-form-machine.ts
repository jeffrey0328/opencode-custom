import type { ProviderConnectMethod } from "@/providers/connect/machine"

export type PresetSetupState =
  | { readonly status: "choosing"; readonly methods: readonly ProviderConnectMethod[] }
  | { readonly status: "key"; readonly methods: readonly ProviderConnectMethod[] }
  | { readonly status: "sign-in"; readonly methods: readonly ProviderConnectMethod[]; readonly index: number }
  | { readonly status: "done" }

export type PresetSetupEvent =
  | { readonly type: "method.selected"; readonly index: number }
  | { readonly type: "back" }
  | { readonly type: "connected" }

export type PresetSetupChoice = {
  readonly kind: "login" | "key" | "legacy"
  readonly index: number
  readonly method: ProviderConnectMethod
}

// A legacy sign-in stays available as a secondary option, while the current sign-in leads the list.
function isLegacySignIn(method: ProviderConnectMethod) {
  if (method.type === "key") return false

  return method.label.toLowerCase().includes("legacy") || method.id.toLowerCase().includes("legacy")
}

/** The methods in the order the choice screen shows: sign-ins, the API key, then legacy sign-ins. */
export function presetSetupChoices(methods: readonly ProviderConnectMethod[]): readonly PresetSetupChoice[] {
  const logins: PresetSetupChoice[] = []
  const keys: PresetSetupChoice[] = []
  const legacy: PresetSetupChoice[] = []

  methods.forEach((method, index) => {
    if (method.type === "key") keys.push({ kind: "key", index, method })
    else if (isLegacySignIn(method)) legacy.push({ kind: "legacy", index, method })
    else logins.push({ kind: "login", index, method })
  })

  return [...logins, ...keys, ...legacy]
}

export function createPresetSetupState(methods: readonly ProviderConnectMethod[]): PresetSetupState {
  const single = methods.length === 1 ? methods[0] : undefined

  if (!single) return { status: "choosing", methods }

  return single.type === "key" ? { status: "key", methods } : { status: "sign-in", methods, index: 0 }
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

  return method.type === "key"
    ? { status: "key", methods: state.methods }
    : { status: "sign-in", methods: state.methods, index: event.index }
}

export type PresetSetupView = {
  readonly status: PresetSetupState["status"]
  readonly choices: readonly PresetSetupChoice[]
  readonly primary: readonly PresetSetupChoice[]
  readonly legacy: readonly PresetSetupChoice[]
  readonly method: ProviderConnectMethod | undefined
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

  if (state.status === "key")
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
