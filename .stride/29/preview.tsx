import "@/runtime/polyfills"
import { createSignal } from "solid-js"
import { render } from "solid-js/web"
import { AppBaseProviders, AppInterface, PlatformProvider } from "@/desktop"
import { createWebPlatform } from "@/runtime/platform/web"
import { StartupOverlay } from "../../packages/desktop/src/renderer/startup/splash"
import {
  createStartupState,
  transitionStartup,
  type StartupEvent,
} from "../../packages/desktop/src/renderer/startup/machine"

// Only the host notifications are simulated. No Electron bridge, sidecar or stored servers.
const params = new URLSearchParams(location.search)
const platform = createWebPlatform("preview").platform
const initial = createStartupState({
  initialUrl: "/",
  route: { type: "home" },
  firstLaunch: !params.has("returning"),
  preview: params.has("preview"),
  reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
})
const [state, setState] = createSignal(initial.state)
const dispatch = (event: StartupEvent) => setState((current) => transitionStartup(current, event).state)

dispatch({ type: "theme.applied" })
dispatch({ type: "locale.settled", locale: "zh" })
dispatch({ type: "plugin-servers.ready" })
dispatch({ type: "sidecar.ready", data: { url: location.origin } })
dispatch({ type: "route.preloaded" })
dispatch({ type: "onboarding.settled" })

render(
  () => (
    <PlatformProvider value={platform}>
      <AppBaseProviders locale="zh">
        <AppInterface servers={[{ type: "http", http: { url: location.origin }, displayName: "工作电脑" }]} />
        <StartupOverlay state={state()} dispatch={dispatch} platform={platform} />
      </AppBaseProviders>
    </PlatformProvider>
  ),
  document.getElementById("root")!,
)

const ready = () => dispatch({ type: "tabs.ready" })
if (params.has("manual")) window.addEventListener("ready", ready, { once: true })
else ready()
