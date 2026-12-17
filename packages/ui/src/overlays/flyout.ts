import { prefersReducedMotion } from "../motion/reduced"
import "./flyout.css"

// Kobalte places a popper flyout and exposes where it landed through --kb-popper-content-transform-origin: the
// origin edge names the anchor side, so "top" means the content sits below its anchor. The mark inverts it into the
// side the flyout sits on, which flyout.css reads to slide it in from the anchor.
const SIDES = { top: "bottom", bottom: "top", left: "right", right: "left" }

// computePosition resolves asynchronously, so the origin lands a frame or two after the content mounts. Polling
// that long covers the first placement; a flyout that never gets one keeps the direction-less animation.
const FRAMES = 10

/**
 * Marks a popper flyout (a menu, a popover, a select list) with `data-flyout-side`, the side it sits on relative to
 * its anchor. Call it from the content's ref; Kobalte sets the origin it reads after the content mounts, so the mark
 * waits for that style write instead of reading a stale one.
 */
export function flyoutSide(element: HTMLElement): void {
  let frame = 0

  const mark = () => {
    const origin = getComputedStyle(element).getPropertyValue("--kb-popper-content-transform-origin")
    const token = origin.trim().split(/\s+/)[0] ?? ""

    if (token !== "top" && token !== "bottom" && token !== "left" && token !== "right") return false

    element.dataset.flyoutSide = SIDES[token]

    return true
  }

  if (mark()) return

  const poll = () => {
    if (mark() || ++frame >= FRAMES) return
    requestAnimationFrame(poll)
  }

  requestAnimationFrame(poll)
}

// The exit slide mirrors the entry's 160ms, so a flyout leaves through the same pace it arrived at.
const EXIT_MS = 160

type FlyoutExit = {
  readonly clone: HTMLElement
  readonly box: DOMRect
  readonly scrollTops: number[]
  stop: () => void
}

// A flyout's last painted shape while it was open. The content unmounts the moment the flyout closes, so the exit
// replays from this snapshot instead of the gone element.
const exits = new WeakMap<HTMLElement, FlyoutExit>()

/**
 * Starts replaying a flyout's exit: while the content is open it keeps a clone and the box the exit layer replays
 * from, refreshed on every change to the open flyout. Call it from the content's ref next to `flyoutSide`; `flyoutExit`
 * plays the exit once the content has unmounted.
 */
export function trackFlyout(element: HTMLElement): void {
  if (exits.has(element) || prefersReducedMotion()) return

  // SAFETY: the tracked element is the flyout content, an HTMLElement, so its clone is one too.
  let clone = element.cloneNode(true) as HTMLElement
  let box = element.getBoundingClientRect()
  let scrollTops: number[] = []
  let placement: MutationObserver | undefined

  // Every change to the open flyout - the popper moving it, an item highlighting, the entry slide settling -
  // refreshes the snapshot the exit replays from.
  const sync = () => {
    // A flyout's last mutations can land as its content unmounts - the focus scope removes its sentinels then -
    // and a detached element measures zero, so the snapshot keeps the last shape painted while connected.
    if (!element.isConnected) return

    // SAFETY: the same flyout content, still an HTMLElement.
    clone = element.cloneNode(true) as HTMLElement
    box = element.getBoundingClientRect()
    scrollTops = [...element.querySelectorAll<HTMLElement>("[data-scrollable]")].map((scroller) => scroller.scrollTop)

    // The ref runs before the content is in the document, so the positioner is only findable once it is.
    // Floating-ui repositions the positioner on scroll and resize by rewriting its inline style, which the
    // content subtree never sees; the positioner's own style attribute carries the flyout's movement.
    if (placement === undefined) {
      const positioner = element.closest("[data-popper-positioner]")

      if (positioner !== null) {
        placement = new MutationObserver(sync)
        placement.observe(positioner, { attributes: true, attributeFilter: ["style"] })
      }
    }
  }

  const content = new MutationObserver(sync)
  content.observe(element, { subtree: true, childList: true, attributes: true })

  // The entry slide moves the content while it plays; the resting place is what the exit replays from.
  element.addEventListener("animationend", sync)

  const stop = () => {
    content.disconnect()
    placement?.disconnect()
    element.removeEventListener("animationend", sync)
    exits.delete(element)
  }

  exits.set(element, {
    get clone() {
      return clone
    },
    get box() {
      return box
    },
    get scrollTops() {
      return scrollTops
    },
    stop,
  })
}

/**
 * Plays a flyout's exit after its content unmounted: an inert layer takes the closed flyout's place, slides it back
 * toward its anchor and fades it out, and removes itself when the slide ends. The real content is gone by then, so
 * the layer replays the shape `trackFlyout` kept.
 *
 * Holding the closed content mounted instead regressed shipped interactions - a held menu kept swallowing its
 * anchor's pointer events, and its aria-hidden and focus scope cancelled a rename opened from one of its items. The
 * layer is plain DOM: no Kobalte interaction, `inert` and `aria-hidden` keep it out of the focus domain and assistive
 * technology, and `pointer-events: none` lets the anchor's next press land straight away. Call it from the content's
 * `onCloseAutoFocus`, which fires once the content is gone.
 */
export function flyoutExit(target: EventTarget | null | undefined): void {
  if (!(target instanceof HTMLElement)) return

  const exit = exits.get(target)

  if (!exit) return

  exit.stop()

  // The side mark lands when the popper places the flyout; one that never got one never entered through a slide
  // either, so its close stays instant. Reduce motion closes at once as well.
  const side = target.dataset.flyoutSide

  if (side !== "top" && side !== "bottom" && side !== "left" && side !== "right") return

  if (prefersReducedMotion()) return

  const ghost = exit.clone

  // The ghost replays the flyout's paint only: identity, focus and open-state marks are stripped so nothing -
  // Kobalte, assistive technology, the browser - acts on it.
  ghost.removeAttribute("id")
  ghost.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"))
  ghost.querySelectorAll("[tabindex]").forEach((el) => el.removeAttribute("tabindex"))
  ghost.querySelectorAll("[data-focus-trap]").forEach((el) => el.remove())
  ghost.removeAttribute("data-expanded")
  ghost.removeAttribute("data-closed")
  ghost.removeAttribute("data-owns-escape")
  ghost.dataset.flyoutSide = side
  ghost.setAttribute("data-flyout-exit", "")
  // app/AGENTS.md: a floating surface is marked for its whole visible lifetime, exit animation included.
  ghost.setAttribute("data-floating-overlay", "")
  ghost.setAttribute("aria-hidden", "true")
  ghost.setAttribute("inert", "")
  ghost.style.position = "fixed"
  ghost.style.left = `${exit.box.left}px`
  ghost.style.top = `${exit.box.top}px`
  ghost.style.width = `${exit.box.width}px`
  ghost.style.height = `${exit.box.height}px`
  ghost.style.boxSizing = "border-box"
  ghost.style.margin = "0"
  ghost.style.pointerEvents = "none"

  document.body.appendChild(ghost)

  const scrollables = ghost.querySelectorAll<HTMLElement>("[data-scrollable]")
  exit.scrollTops.forEach((top, index) => {
    const scroller = scrollables[index]

    if (scroller) scroller.scrollTop = top
  })

  const fallback = setTimeout(() => ghost.remove(), EXIT_MS + 100)

  const remove = () => {
    clearTimeout(fallback)
    ghost.remove()
  }

  ghost.addEventListener("animationend", remove, { once: true })
  ghost.addEventListener("animationcancel", remove, { once: true })
}