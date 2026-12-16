import { For, Show, createUniqueId } from "solid-js"
import { TextInput } from "@opencode/ui/text-input"
import { useLanguage } from "@/runtime/i18n/language"
import { contextMarks, contextMax, contextPosition, contextValue, isValidContext } from "./model-context-scale"
import "./model-context-slider.css"

export function ModelContextSlider(props: {
  value: string
  fallback?: number
  disabled: boolean
  label: string
  onInput: (value: string) => void
}) {
  const language = useLanguage()
  const errorID = createUniqueId()

  const reading = () =>
    props.value ||
    (props.fallback ? `${language.t("common.default")} (${props.fallback})` : language.t("common.default"))

  const invalid = () => !isValidContext(props.value)

  return (
    <div data-component="model-context-slider">
      <div data-slot="model-context-heading">
        <span>{language.t("settings.providers.custom.models.context.label")}</span>
        <TextInput
          type="text"
          inputmode="numeric"
          numeric
          appearance="small"
          value={props.value}
          placeholder={
            props.fallback === undefined
              ? language.t("common.default")
              : `${language.t("common.default")} (${props.fallback})`
          }
          disabled={props.disabled}
          invalid={invalid()}
          aria-label={props.label}
          aria-describedby={invalid() ? errorID : undefined}
          onInput={(event) => props.onInput(event.currentTarget.value)}
        />
      </div>
      <Show when={invalid()}>
        <div id={errorID} data-slot="model-context-error">
          {language.t("provider.connect.form.number")}
        </div>
      </Show>
      <div data-slot="model-context-scale">
        <div data-slot="model-context-track" aria-hidden="true">
          <For each={contextMarks}>
            {(_, index) => (
              <span
                data-slot="model-context-mark"
                style={{ "inset-inline-start": `${((index() + 1) * 100) / contextMarks.length}%` }}
              />
            )}
          </For>
        </div>
        <input
          type="range"
          min="0"
          max={contextMax}
          step="1"
          value={contextPosition(props.value)}
          disabled={props.disabled}
          aria-label={props.label}
          aria-valuetext={reading()}
          onInput={(event) => {
            const value = contextValue(event.currentTarget.valueAsNumber, true)

            event.currentTarget.value = String(contextPosition(value))
            props.onInput(value)
          }}
          onKeyDown={(event) => {
            const position = contextPosition(props.value)
            const horizontal = event.key === "ArrowLeft" || event.key === "ArrowRight"
            const rtl = horizontal && getComputedStyle(event.currentTarget).direction === "rtl"

            const keys = new Map([
              ["Home", 0],
              ["End", contextMax],
              ["PageUp", position + 100],
              ["PageDown", position - 100],
              ["ArrowUp", position + 1],
              ["ArrowDown", position - 1],
              ["ArrowLeft", position + (rtl ? 1 : -1)],
              ["ArrowRight", position + (rtl ? -1 : 1)],
            ])

            const next = keys.get(event.key)

            if (next === undefined) return

            event.preventDefault()
            props.onInput(contextValue(next))
          }}
        />
        <div data-slot="model-context-labels" aria-hidden="true">
          <For each={contextMarks}>
            {(mark, index) => (
              <span
                data-slot="model-context-label"
                data-secondary={index() % 2 === 1 && index() !== contextMarks.length - 1 ? "" : undefined}
                style={{ "inset-inline-start": `${((index() + 1) * 100) / contextMarks.length}%` }}
              >
                {mark.label}
              </span>
            )}
          </For>
        </div>
      </div>
    </div>
  )
}
