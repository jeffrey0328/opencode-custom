import { splitProps } from "solid-js"
import { ResizeHandle, type ResizeHandleProps } from "@opencode/ui/resize-handle"
import { useLanguage } from "@/runtime/i18n/language"

export function WorkspaceResizeHandle(props: ResizeHandleProps & { side: "left" | "right"; reset: () => void }) {
  const language = useLanguage()
  const [local, rest] = splitProps(props, ["side", "reset", "class", "onKeyDown", "onDblClick"])

  return (
    <ResizeHandle
      {...rest}
      edge={local.side === "left" ? "end" : "start"}
      class={`workspace-resize touch-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-v2-border-border-focus ${local.class ?? ""}`}
      role="separator"
      tabIndex={0}
      aria-label={language.t(local.side === "left" ? "workspace.resizeLeft" : "workspace.resizeRight")}
      aria-orientation="vertical"
      aria-valuemin={props.min}
      aria-valuemax={props.max}
      aria-valuenow={props.size}
      onDblClick={() => local.reset()}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault()
          local.reset()

          return
        }

        const rtl = getComputedStyle(event.currentTarget).direction === "rtl"
        const sign = (local.side === "left") !== rtl ? 1 : -1

        const value = new Map([
          ["Home", props.min],
          ["End", props.max],
          ["ArrowLeft", props.size - sign * 24],
          ["ArrowRight", props.size + sign * 24],
        ]).get(event.key)

        if (value === undefined) return
        event.preventDefault()
        props.onResize(Math.min(props.max, Math.max(props.min, value)))
      }}
    />
  )
}
