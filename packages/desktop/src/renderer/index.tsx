// @refresh reload

// The splash paints before the app graph loads, so the fonts and tokens it uses must arrive with the entry, as the
// HTML stylesheet did before the split.
import "@opencode/app/index.css"
import "./diagnostics"
// The preload posts the port once, as soon as the document loads.
import "./ipc-client"
import { createSignal } from "solid-js"
import { render } from "solid-js/web"
import { api } from "./api"
import { createEntryState, transitionEntry, type EntryEffect, type EntryEvent } from "./startup/entry-machine"
import { requireRendererRoot } from "./startup/root"
import { StartupOverlay, type StartupDriver } from "./startup/splash"

const root = requireRendererRoot()

const [driver, setDriver] = createSignal<StartupDriver>()

// The splash outlives the application graph's load, even if the animation finishes before the startup driver exists.
const ready = Promise.withResolvers<StartupDriver>()

render(
  () => (
    <StartupOverlay
      state={driver()?.state()}
      dispatch={(event) => void ready.promise.then((startup) => startup.dispatch(event))}
    />
  ),
  document.body.appendChild(document.createElement("div")),
)

// The application graph loads after that first paint. Until it arrives the splash is the only part of the window
// that exists, so its owner is also the one that reports a graph that never arrives.
createEntryDriver({
  load: (startup) => {
    setDriver(startup)
    ready.resolve(startup)
  },
})

function createEntryDriver(input: { readonly load: (startup: StartupDriver) => void }) {
  const initial = createEntryState()
  const [state, setState] = createSignal(initial.state)
  const timers = new Set<ReturnType<typeof setTimeout>>()

  function dispatch(event: EntryEvent) {
    const next = transitionEntry(state(), event)

    setState(next.state)
    next.effects.forEach(run)
  }

  // A graph that throws while it evaluates, or never settles, tells main so the window shows its recovery prompt
  // instead of the splash alone, and leaves the reason in the log either way.
  function fail(failure: { readonly error: unknown }) {
    console.error("[desktop-startup] the application failed to load", failure.error)
    const message = failure.error instanceof Error ? failure.error.message : String(failure.error)

    void api.reportStartupFailure(message).catch(() => undefined)
    dispatch({ type: "graph.failed", error: failure.error })
  }

  function run(effect: EntryEffect) {
    if (effect.type === "start-timer") {
      timers.add(setTimeout(() => dispatch({ type: "graph.timed-out" }), effect.timeoutMs))

      return
    }

    if (effect.type === "cancel-timer") {
      timers.forEach(clearTimeout)
      timers.clear()

      return
    }

    // The root starts clean; a first render that threw may have left part of the app behind.
    root.replaceChildren()
    void import("./boot").then(
      ({ boot }) => {
        try {
          boot(root, input.load)
        } catch (error) {
          fail({ error })

          return
        }

        dispatch({ type: "graph.loaded" })
      },
      (error) => fail({ error }),
    )
  }

  initial.effects.forEach(run)
}
