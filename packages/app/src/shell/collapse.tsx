import { Show, createEffect, createSignal, on, type Accessor, type ParentProps } from "solid-js"
import { createPresence } from "@/runtime/presence"

/**
 * A collapsible region that slides its content down open and up shut, the grid paradigm the project rows use: the
 * wrapper animates `grid-template-rows` between the content's height and zero, so the slide follows the content
 * instead of clipping it. The content stays mounted through the exit slide and unmounts after it, and `inert` keeps
 * a collapsed region out of focus and assistive technology. Reduce Motion shows and hides it at once.
 */
export function Collapse(props: ParentProps<{ collapsed: Accessor<boolean>; class?: string }>) {
  let element: HTMLDivElement | undefined
  const [animated, setAnimated] = createSignal(false)
  const presence = createPresence({ show: () => !props.collapsed(), element: () => element ?? null })

  // A region that mounts fresh slides open only once the user has toggled one; the first render appears as it is.
  createEffect(on(() => props.collapsed(), () => setAnimated(true), { defer: true }))

  return (
    <div
      ref={element}
      class={props.class}
      data-collapsed={props.collapsed() || undefined}
      data-animated={animated() || undefined}
      inert={props.collapsed()}
    >
      <div>
        <Show when={presence.present()}>{props.children}</Show>
      </div>
    </div>
  )
}