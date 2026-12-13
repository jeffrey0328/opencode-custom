import { Splash } from "@opencode/ui/logo"
import { Wordmark } from "@opencode/ui/wordmark"
import { BrandSplash, type Platform } from "@opencode/app/desktop"
import { onCleanup, onMount, Show } from "solid-js"
import {
  selectDrawingPaused,
  selectFirstLaunchSplash,
  selectOverlayFading,
  selectOverlayMounted,
  selectSplashDeep,
  type StartupEvent,
  type StartupState,
} from "./machine"
import "./splash.css"

const branded = import.meta.env.VITE_OPENCODE_CHANNEL === "prod"

type StartupOverlayProps = {
  state: StartupState
  dispatch: (event: StartupEvent) => void
  platform: Platform
}

export function StartupOverlay(props: StartupOverlayProps) {
  const fading = () => selectOverlayFading(props.state)

  return (
    <Show when={selectOverlayMounted(props.state)}>
      <div
        data-component="startup-overlay"
        data-tauri-drag-region={fading() ? undefined : true}
        class="fixed inset-0 z-[100] transition-opacity duration-300 ease-out"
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
  const paused = () => selectDrawingPaused(props.state)
  const drawn = () => props.dispatch({ type: "drawing.ended" })

  onMount(() => {
    if (!paused()) return
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)")

    const start = () => {
      if (document.visibilityState !== "visible" || !document.hasFocus()) return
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

  if (branded) return <BrandSplash paused={paused()} fading={selectOverlayFading(props.state)} onDrawEnd={drawn} />

  const deep = () => selectSplashDeep(props.state)

  const titlebarHeight = () => {
    const zoom = props.platform.webviewZoom?.() ?? 1

    if (props.platform.os === "macos") return `max(36px, ${36 / zoom}px)`

    if (props.platform.os === "windows")
      return `max(36px, env(titlebar-area-height, ${44 / Math.min(Math.max(zoom, 0.25), 1)}px))`

    return "36px"
  }

  return (
    <Show
      when={selectFirstLaunchSplash(props.state)}
      fallback={
        <div
          data-component="startup-splash"
          class="h-dvh w-screen flex flex-col items-center justify-center"
          classList={{
            "bg-v2-background-bg-deep": deep(),
            "bg-v2-background-bg-base": !deep(),
          }}
        >
          <Splash class="w-16 h-20 opacity-50 animate-pulse" />
        </div>
      }
    >
      <div
        data-component="first-launch-splash"
        data-drawing={paused() ? "pending" : "running"}
        aria-hidden="true"
        class="h-dvh w-screen bg-v2-background-bg-base"
        style={{
          // Match the default session's titlebar, panel insets, and wordmark position.
          "padding-block-start": `calc(${titlebarHeight()} + ${props.platform.os === "windows" ? 1 : 8}px)`,
          "padding-block-end": "8px",
          "padding-inline": "32px",
        }}
        onAnimationEnd={(event) => {
          if (event.animationName === "first-launch-wordmark-draw") drawn()
        }}
      >
        <div class="relative size-full">
          <div class="absolute inset-x-0 top-[25.375%]">
            <div class="mx-auto w-full max-w-[720px]">
              <Wordmark
                outline
                fade={false}
                muted={false}
                class="mx-auto block h-auto w-4/5 text-v2-icon-icon-faint opacity-50"
              />
            </div>
          </div>
        </div>
      </div>
    </Show>
  )
}
