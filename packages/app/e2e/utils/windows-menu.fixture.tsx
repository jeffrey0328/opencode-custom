import { MemoryRouter, createMemoryHistory } from "@solidjs/router"
import { createStore } from "solid-js/store"
import { render } from "solid-js/web"
import type { Bridge } from "@opencode/plugin/gui/host"
import { AppBaseProviders, AppInterface } from "../../src/app"
import { PlatformProvider, type Platform } from "../../src/runtime/platform/platform"

// The app on a Windows desktop platform, so the titlebar shows the app menu. Menu actions are listed in an output.
// `path` opens a route other than Home. `holdOpen` records an opened path but never answers, like an editor that keeps
// the launch running until it exits. `locale` boots the UI in another language than the default English.
export function mount(input: {
  server: string
  path?: string
  os?: "macos" | "linux"
  locale?: "zh"
  openApps?: boolean
  holdOpen?: boolean
  dictation?: "success" | "failure" | "pending"
}) {
  const root = document.getElementById("root")

  if (!root) throw new Error("Missing fixture root")
  const history = createMemoryHistory()

  if (input.path) history.set({ value: input.path, replace: true })
  render(() => {
    const [store, setStore] = createStore<{
      actions: string[]
      opened: { path: string; app?: string }[]
      revealed: string[]
      trafficLights?: { x: number; y: number }
      recordings: number[]
      smoothScrolling: boolean
    }>({
      actions: [],
      opened: [],
      revealed: [],
      recordings: [],
      smoothScrolling: true,
    })

    const unused = async () => {
      throw new Error("Unexpected fixture action")
    }

    // No main-process plugins run in this fixture.
    const bridge: Bridge = {
      packaged: false,
      call: unused,
      subscribe: async () => ({ available: false }),
      on: () => () => undefined,
      embed: () => undefined,
      capture: async () => undefined,
      runMenubarItem: () => undefined,
      configure: () => undefined,
      pluginGuis: async () => ({ plugins: [], reserved: [] }),
      manager: {
        list: async () => [],
        enable: async () => undefined,
        disable: async () => undefined,
        reload: async () => undefined,
      },
    }

    const platform: Platform = {
      platform: "desktop",
      os: input.os ?? "windows",
      windowID: "windows-menu-test",
      openExternal: () => undefined,
      openDirectoryPickerDialog: async () => null,
      notify: async () => undefined,
      restart: unused,
      plugins: bridge,
      getSmoothScrollingEnabled: async () => store.smoothScrolling,
      setSmoothScrollingEnabled: async (enabled) => void setStore("smoothScrolling", enabled),
      runDesktopMenuAction: (action) => setStore("actions", (actions) => [...actions, action]),
      setTrafficLightsPosition: async (position) => void setStore("trafficLights", { x: position.x, y: position.y }),
    }

    if (input.dictation) {
      platform.transcribeVoice = async (pcm) => {
        setStore("recordings", (recordings) => [...recordings, pcm.length])

        if (input.dictation === "failure") throw new Error("Recognition failed")

        if (input.dictation === "pending") return new Promise<string>(() => undefined)

        return "Recognized speech"
      }
    }

    if (input.openApps) {
      platform.checkAppExists = async (app) => app === "Visual Studio Code" || app === "code"
      platform.openPath = (path, app) => {
        setStore("opened", (opened) => [...opened, { path, app }])

        return input.holdOpen ? new Promise<void>(() => undefined) : Promise.resolve()
      }

      platform.revealPath = async (path) => {
        setStore("revealed", (revealed) => [...revealed, path])

        return true
      }
    }

    return (
      <PlatformProvider value={platform}>
        <AppBaseProviders locale={input.locale}>
          <output aria-label="Desktop menu actions">{store.actions.join(",")}</output>
          <output aria-label="Opened paths" class="sr-only">
            {JSON.stringify(store.opened)}
          </output>
          <output aria-label="Revealed paths" class="sr-only">
            {JSON.stringify(store.revealed)}
          </output>
          <output aria-label="Traffic lights" class="sr-only">
            {JSON.stringify(store.trafficLights ?? null)}
          </output>
          <output aria-label="Dictation recordings" class="sr-only">
            {JSON.stringify(store.recordings)}
          </output>
          <AppInterface
            servers={[{ type: "sidecar", variant: "base", displayName: "Local Server", http: { url: input.server } }]}
            router={(props) => <MemoryRouter {...props} history={history} />}
          />
        </AppBaseProviders>
      </PlatformProvider>
    )
  }, root)
}
