import { Control, Description, ErrorMessage, Input, Label, Root, Thumb } from "@kobalte/core/switch"
import { reportOperation } from "@opencode/util/oplog"
import { Show, splitProps } from "solid-js"
import type { ComponentProps, ParentProps } from "solid-js"
import "./switch.css"

export interface SwitchProps extends ParentProps<ComponentProps<typeof Root>> {
  // I think we should consolidate - ask designers.
  appearance?: "standard" | "compact"
  hideLabel?: boolean
  description?: string
  /** Stable identifier the operation log records for a toggle; absent, it falls back to a generic label. */
  "data-action"?: string
}

export function Switch(props: SwitchProps) {
  const [local, others] = splitProps(props, ["children", "class", "appearance", "hideLabel", "description", "onChange"])

  const onChange = (checked: boolean) => {
    reportOperation({
      category: "ui",
      action: "toggle",
      data: { target: props["data-action"] ?? "switch", value: checked },
    })
    local.onChange?.(checked)
  }

  return (
    <Root {...others} onChange={onChange} class={local.class} data-component="switch" data-appearance={local.appearance ?? "compact"}>
      <Input data-slot="switch-input" />
      <Show when={local.children}>
        {(label) => (
          <Label data-slot="switch-label" classList={{ "sr-only": local.hideLabel }}>
            {label()}
          </Label>
        )}
      </Show>
      <Show when={local.description}>
        <Description data-slot="switch-description">{local.description}</Description>
      </Show>
      <Control data-slot="switch-control">
        <Thumb data-slot="switch-thumb" />
      </Control>
      <ErrorMessage data-slot="switch-error" />
    </Root>
  )
}
