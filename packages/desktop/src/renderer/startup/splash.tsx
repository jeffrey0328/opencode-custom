import { BrandSplash } from "@opencode/app/brand-splash"
import { createEffect, onCleanup, onMount, Show } from "solid-js"
import {
  selectDrawingPaused,
  selectOverlayFading,
  selectOverlayMounted,
  type StartupEvent,
  type StartupState,
} from "./machine"

export type StartupDriver = {
  state: () => StartupState
  dispatch: (event: StartupEvent) => void
}

type StartupOverlayProps = {
  state?: StartupState
  dispatch: StartupDriver["dispatch"]
}

export function StartupOverlay(props: StartupOverlayProps) {
  const fading = () => props.state && selectOverlayFading(props.state)

  return (
    <Show when={!props.state || selectOverlayMounted(props.state)}>
      <div
        data-component="startup-overlay"
        data-tauri-drag-region={fading() ? undefined : true}
        style={{ position: "fixed", inset: "0", "z-index": 100 }}
        class="transition-opacity duration-300 ease-out"
        classList={{ "pointer-events-none opacity-0": fading() }}
        onTransitionEnd={(event) => {
          if (event.target !== event.currentTarget) return
          props.dispatch({ type: "overlay.transition-ended" })
        }}
      >
        <LoadingSplash {...props} />
      </div>
    </Show>
  )
}

function LoadingSplash(props: StartupOverlayProps) {
  const paused = () => props.state ? selectDrawingPaused(props.state) : import.meta.env.OPENCODE_TEST_ONBOARDING
  const drawn = () => props.dispatch({ type: "drawing.ended" })

  // A missing animationend (for example a stylesheet change) must not hold up a ready window.
  createEffect(() => {
    if (paused()) return
    const timeout = window.setTimeout(drawn, 1500)
    onCleanup(() => clearTimeout(timeout))
  })

  onMount(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)")

    const start = () => {
      if (paused() && document.visibilityState === "visible" && document.hasFocus())
        props.dispatch({ type: "drawing.started" })

      if (motion.matches) drawn()
    }

    window.addEventListener("focus", start)
    document.addEventListener("visibilitychange", start)
    motion.addEventListener("change", start)
    start()
    onCleanup(() => {
      window.removeEventListener("focus", start)
      document.removeEventListener("visibilitychange", start)
      motion.removeEventListener("change", start)
    })
  })

  return <BrandSplash paused={paused()} fading={props.state && selectOverlayFading(props.state)} onDrawEnd={drawn} />
}
