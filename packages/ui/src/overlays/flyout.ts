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
 *
 * The close stays instant on purpose: holding closed content mounted for an exit animation (Kobalte's presence hold)
 * regressed shipped interactions — a held menu kept swallowing its anchor's pointer events, and a held menu's
 * aria-hidden and focus scope cancelled a rename opened from one of its items.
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