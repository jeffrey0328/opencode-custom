import { createMediaQuery } from "@solid-primitives/media"
import type { ParentProps } from "solid-js"
import "@/shell/mobile-theme.css"

export function SessionRouteFrame(props: ParentProps<{ padded?: boolean }>) {
  return (
    <div
      class="relative flex size-full flex-col"
      classList={{
        "px-[var(--shell-inline-inset,8px)] pb-[var(--shell-bottom-inset,8px)] pt-[var(--shell-top-inset,8px)]":
          props.padded,
      }}
    >
      {props.children}
    </div>
  )
}

export function SessionPanelFrame(props: ParentProps<{ raised?: boolean }>) {
  // A phone's conversation page is the screen itself: no raised panel, and the prototype's colours.
  const mobile = createMediaQuery("(max-width: 767px)")

  return (
    <div
      data-slot="session-panel-frame"
      class="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-[10px] bg-v2-background-bg-base"
      classList={{
        "shadow-[var(--v2-elevation-raised)]": props.raised && !mobile(),
        "rounded-none": mobile(),
      }}
      style={{ "background-color": mobile() ? "var(--phone-bg)" : undefined }}
    >
      {props.children}
    </div>
  )
}
