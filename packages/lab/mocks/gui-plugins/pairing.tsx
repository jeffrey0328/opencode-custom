import { useDialog } from "@opencode/ui/context/dialog"
import { QueryClient, QueryClientProvider } from "@tanstack/solid-query"
import { createSignal, type JSX } from "solid-js"
import { usePlugin, type IpcClient } from "../../../plugin/src/gui/index"
import { PluginContext } from "../../../plugin/src/gui/internal"
import type { Pairing } from "../../../gui-plugins/src/pairing/contract"
import { REMOTE_READ_RETRIES } from "../../../gui-plugins/src/pairing/machine"
import type { PairingServer } from "../../../gui-plugins/src/pairing/page"
import type { VisitorNames } from "../../../gui-plugins/src/pairing/visitor-names"
// The pairing page renders inside the app's settings page, which brings these styles.
import "@/settings/settings.css"

export const pairingResponses = [
  "Normal",
  "Remote read fails",
  "Remote change fails",
  "Remote change rate-limited",
  "Self-registration disabled",
  "Credential revoked",
  "Screen read fails",
  "Screen change fails",
  "Tunnel connects slowly",
  "Code arrives slowly",
  "Code request fails",
  "Code refresh fails",
  "Copy fails",
  "Approval fails",
  "Approval never answers",
] as const

export type Response = (typeof pairingResponses)[number]

async function slowResponse(signal?: AbortSignal) {
  await new Promise<void>((resolve) => setTimeout(resolve, 2000))
  signal?.throwIfAborted()
}

/** In-memory settings, tunnel discovery, codes and clipboard, scoped to one page instance. */
export function pairingRemote(input: {
  enabled: boolean
  screenActive?: boolean
  response?: Response
  expiresIn?: number
  visitors?: readonly { id: string; name: string; kind?: string }[]
}) {
  const state = {
    enabled: input.enabled,
    screen: input.screenActive ?? false,
    issued: 0,
    tunnelPolls: input.response === "Tunnel connects slowly" ? 3 : 0,
    // Exhaust the automatic read retries. A manual retry (or the next write, request or copy) can then succeed.
    failures:
      input.response === "Remote read fails" || input.response === "Screen read fails" ? REMOTE_READ_RETRIES + 1 : 1,
  }

  const fail = (operation: Response) => {
    if (input.response !== operation || state.failures === 0) return

    state.failures -= 1
    throw new Error(operation)
  }

  const server: PairingServer = { builtin: true }

  const client: IpcClient<typeof Pairing.spec> = {
    address: async () => {
      if (state.enabled && state.tunnelPolls === 0) return "https://pairing.invalid/opencode/"
      if (state.tunnelPolls > 0) state.tunnelPolls -= 1

      return ""
    },
    invite: async (options) => {
      if (input.response === "Code arrives slowly") await slowResponse(options?.signal)
      if (state.issued > 0) fail("Code refresh fails")
      fail("Code request fails")
      state.issued += 1
      const code = btoa(`lab:${String(state.issued).padStart(10, "0")}`).replace(/=+$/, "")

      return { code, expires_in: input.expiresIn ?? 120 }
    },
    visitors: async () => [...(input.visitors ?? [])],
    revokeVisitor: async () => true,
    remote: async () => {
      fail("Remote read fails")

      return state.enabled
    },
    setRemote: async (enabled, options) => {
      await slowResponse(options?.signal)
      // A named registration failure answers with the reason; the retry can then succeed once the named
      // condition clears. Self-registration staying off fails every time, and so does a revoked credential:
      // only an administrator issuing a new device code can replace it.
      if (input.response === "Remote change rate-limited" && state.failures > 0) {
        state.failures -= 1
        return { failed: "rate-limited" }
      }
      if (input.response === "Self-registration disabled") return { failed: "enroll-disabled" }
      if (input.response === "Credential revoked") return { failed: "revoked" }
      fail("Remote change fails")
      state.enabled = enabled
      return "ok"
    },
    screenActive: async () => {
      fail("Screen read fails")

      return state.screen
    },
    setScreenActive: async (enabled) => {
      fail("Screen change fails")
      state.screen = enabled
    },
    // The confirmation dialog's decisions: the fixture answers instantly unless a scenario says otherwise.
    approvePairing: async () => {
      if (input.response === "Approval never answers") await new Promise<never>(() => {})
      if (input.response === "Approval fails") fail("Approval fails")

      return "approved"
    },
    rejectPairing: async () => "rejected",
    state: () => undefined,
    on: () => () => undefined,
  }

  return { server, client, copy: async () => fail("Copy fails") }
}

/**
 * Stands in for the HostApis the pairing page reads that plugin pages do not provide: dialogs through the app's
 * dialog stack, and a fixture clipboard.
 */
export function PairingHost(props: { children: JSX.Element; copy?: () => Promise<void>; desktop?: boolean }) {
  const base = usePlugin()

  const dialog = useDialog()

  const client = new QueryClient()

  // The window host gives the plugin its stores; the lab keeps their names in memory, so a loaded device renders.
  const names = () => {
    const [value, setValue] = createSignal<VisitorNames>({ names: {} })

    return {
      get value() {
        return value()
      },
      set: setValue,
    }
  }

  // Dialogs render in the app's dialog stack, outside this subtree, so they get the context again as the host does.
  const scoped = (render: () => JSX.Element) => (
    <QueryClientProvider client={client}>
      <PluginContext.Provider value={context}>{render()}</PluginContext.Provider>
    </QueryClientProvider>
  )
  const context: typeof base = Object.create(base, {
    dialogs: {
      value: {
        open: (render: () => JSX.Element) => {
          void dialog.show(() => scoped(render))
          return { close: () => dialog.close() }
        },
      },
    },
    system: { value: { copy: props.copy ?? (async () => undefined) } },
    stores: { value: { visitorNames: names(), computerNames: names() } },
  })

  return scoped(() => (
    <div
      class="settings-screen"
      data-bean-settings={props.desktop ? "" : undefined}
      style={{ "max-width": "820px", padding: "32px", margin: "0 auto" }}
    >
      {props.children}
    </div>
  ))
}
