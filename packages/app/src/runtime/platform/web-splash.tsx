import { createSignal, onCleanup, onMount, Show } from "solid-js"
import { BrandSplash } from "./brand-splash"

const SEEN = "opencode-brand-splash-seen"

/** The browser (desktop-width) counterpart of the desktop shell's startup overlay: once per tab session. */
export function WebSplash() {
  const [mounted, setMounted] = createSignal(true)
  const [fading, setFading] = createSignal(false)

  const fade = () => setFading(true)

  onMount(() => {
    // A missing animationend (stylesheet swap, background tab) must not leave the veil up forever.
    const drawFallback = window.setTimeout(fade, 1600)
    const fadeFallback = window.setTimeout(() => setMounted(false), 2600)
    onCleanup(() => {
      clearTimeout(drawFallback)
      clearTimeout(fadeFallback)
    })
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) fade()
  })

  return (
    <Show when={mounted()}>
      <div
        data-component="web-splash"
        style={{ position: "fixed", inset: "0", "z-index": 100 }}
        // Purely visual: clicks pass through to the app loading underneath, so the veil never blocks input or tests.
        class="pointer-events-none transition-opacity duration-300 ease-out"
        classList={{ "opacity-0": fading() }}
        onTransitionEnd={(event) => {
          if (event.target === event.currentTarget && fading()) setMounted(false)
        }}
      >
        <BrandSplash fading={fading()} onDrawEnd={fade} onFadeEnd={() => setMounted(false)} />
      </div>
    </Show>
  )
}

/** Whether this tab session still owes the startup animation (phone hub and settings popups opt out). */
export function webSplashDue(settingsWindow: boolean) {
  if (settingsWindow) return false
  try {
    if (sessionStorage.getItem(SEEN)) return false
    sessionStorage.setItem(SEEN, "1")
  } catch {
    return false
  }
  return true
}
