import { Component, For, Show, createSignal } from "solid-js"
import { Select } from "@opencode/ui/select"
import { Switch } from "@opencode/ui/switch"
import { useTheme } from "@opencode/ui/theme/context"
import { createMediaQuery } from "@solid-primitives/media"
import { useLanguage } from "@/runtime/i18n/language"
import { ExternalLink } from "@/runtime/platform/external-link"
import { SettingsList } from "@/settings/list"
import { SettingsRow } from "@/settings/row"
import { useSettingsSurface } from "@/settings/surface"
import { createAppearanceSettingsController, type AppearanceSettingsController } from "@/settings/general/controllers"
import { readableOn, type DesktopColorKey } from "@/settings/appearance/desktop-colors"
import { PhonePalette } from "@/settings/appearance/phone-palette"
import { active, closed, preview, transition } from "@/settings/appearance/phone-palette-machine"
import { ThemePicker } from "./theme-picker"
import "@/settings/settings.css"
import "./appearance.css"

const desktopColorOptions = [
  { key: "primary", label: "settings.desktop.appearance.color.primary" },
  { key: "background", label: "settings.desktop.appearance.color.background" },
  { key: "highlight", label: "settings.desktop.appearance.color.highlight" },
  { key: "warning", label: "settings.desktop.appearance.color.warning" },
] as const

const desktopColorRow = "flex w-full items-center gap-3 px-3.5 py-3 text-start"

/**
 * The desktop's four colours, one row each. A row opens the phone's palette in place and previews the colour on the
 * page as it is dragged; cancelling or Escape paints back the saved colour.
 */
function DesktopColorRows(props: { appearance: AppearanceSettingsController }) {
  const language = useLanguage()
  const theme = useTheme()
  const [picker, setPicker] = createSignal(closed)
  const current = (key: DesktopColorKey) => props.appearance.desktopColors.current()[key]

  const paint = (key: DesktopColorKey, color: string) => {
    const root = document.documentElement.style
    root.setProperty(`--desktop-${theme.mode()}-${key}`, color)

    if (key === "highlight") root.setProperty(`--desktop-${theme.mode()}-on-highlight`, readableOn(color))

    if (key === "warning") root.setProperty(`--desktop-${theme.mode()}-on-warning`, readableOn(color))
  }

  const dispatch = (event: Parameters<typeof transition>[1]) => setPicker(transition(picker(), event))

  return (
    <>
      <For each={desktopColorOptions}>
        {(option) => {
          const expanded = () => active(picker()) === option.key
          const shown = () => (expanded() && preview(picker())) || current(option.key)

          return (
            <div
              onKeyDown={(event) => {
                if (event.key !== "Escape" || !expanded()) return
                event.preventDefault()
                paint(option.key, current(option.key))
                dispatch({ type: "close" })
              }}
            >
              <button
                type="button"
                class={desktopColorRow}
                data-action={`desktop-color-${option.key}`}
                aria-expanded={expanded()}
                onClick={() => dispatch({ type: "toggle", key: option.key })}
              >
                <span class="min-w-0 flex-1">
                  {language.t(option.label)}
                  <small class="block text-[0.8em] leading-[1.3] text-v2-text-text-muted">{shown().toUpperCase()}</small>
                </span>
                <span class="size-5 rounded-full border border-v2-border-border-base" style={{ background: shown() }} />
              </button>
              <Show when={expanded() && theme.mode()} keyed>
                {(mode) => (
                  <PhonePalette
                    color={current(option.key)}
                    surface={option.key === "primary" || option.key === "background"}
                    scheme={mode}
                    onPreview={(color) => {
                      paint(option.key, color)
                      dispatch({ type: "preview", color })
                    }}
                    onCancel={() => {
                      paint(option.key, current(option.key))
                      dispatch({ type: "close" })
                    }}
                    onSelect={(value) => {
                      props.appearance.desktopColors.select(option.key, value)
                      dispatch({ type: "close" })
                    }}
                  />
                )}
              </Show>
            </div>
          )
        }}
      </For>
      <button
        type="button"
        class={desktopColorRow}
        data-action="desktop-colors-reset"
        onClick={() => {
          dispatch({ type: "close" })
          props.appearance.desktopColors.reset()
        }}
      >
        <span class="min-w-0 flex-1">{language.t("settings.desktop.appearance.color.reset")}</span>
      </button>
    </>
  )
}

const schemeOptions: ("system" | "light" | "dark")[] = ["system", "light", "dark"]

const reduceMotionOptions = [
  { value: "system" as const, label: "settings.appearance.row.reduceMotion.system" as const },
  { value: "on" as const, label: "settings.appearance.row.reduceMotion.on" as const },
  { value: "off" as const, label: "settings.appearance.row.reduceMotion.off" as const },
]

const fontSettings = {
  ui: {
    action: "settings-ui-font",
    title: "settings.general.row.uiFont.title",
    description: "settings.general.row.uiFont.description",
  },
  code: {
    action: "settings-code-font",
    title: "settings.general.row.font.title",
    description: "settings.general.row.font.description",
  },
  terminal: {
    action: "settings-terminal-font",
    title: "settings.general.row.terminalFont.title",
    description: "settings.general.row.terminalFont.description",
  },
} as const

const FontSetting: Component<{
  kind: "ui" | "code" | "terminal"
  fonts: AppearanceSettingsController["fonts"]
}> = (props) => {
  const language = useLanguage()
  const config = () => fontSettings[props.kind]
  const font = () => props.fonts[props.kind]

  return (
    <SettingsRow title={language.t(config().title)} description={language.t(config().description)}>
      <Select
        data-action={config().action}
        aria-label={language.t(config().title)}
        options={font().options()}
        current={font().current()}
        value={(option) => option.value}
        label={(option) => option.label}
        placement="bottom-end"
        gutter={6}
        onSelect={(option) => option && font().select(option.value)}
      />
    </SettingsRow>
  )
}

export const SettingsAppearance: Component = () => {
  const language = useLanguage()
  const appearance = createAppearanceSettingsController()
  const surface = useSettingsSurface()
  const reduced = createMediaQuery("(prefers-reduced-motion: reduce)")

  return (
    <Show
      when={surface.desktop()}
      fallback={
        <>
          <div class="settings-tab-header">
            <div class="settings-tab-header-row">
              <div class="flex flex-col gap-1">
                <h2 class="settings-tab-title">{language.t("settings.general.section.appearance")}</h2>
                <span class="text-11-regular text-v2-text-text-muted">
                  {language.t("settings.appearance.description")}
                </span>
              </div>
            </div>
          </div>

          <div class="settings-tab-body">
            <div class="settings-section">
              <SettingsList>
                <SettingsRow
                  title={language.t("settings.general.row.colorScheme.title")}
                  description={language.t("settings.general.row.colorScheme.description")}
                >
                  <Select
                    data-action="settings-color-scheme"
                    options={schemeOptions}
                    current={schemeOptions.find((option) => option === appearance.scheme.current())}
                    placement="bottom-end"
                    gutter={6}
                    label={(option) => {
                      if (option === "system") return language.t("theme.scheme.system")

                      if (option === "light") return language.t("theme.scheme.light")

                      return language.t("theme.scheme.dark")
                    }}
                    onSelect={(option) => option && appearance.scheme.select(option)}
                  />
                </SettingsRow>

                <SettingsRow
                  title={language.t("settings.general.row.theme.title")}
                  description={
                    <>
                      {language.t("settings.general.row.theme.description")}{" "}
                      <ExternalLink class="settings-link" href="https://opencode.ai/docs/themes">
                        {language.t("common.learnMore")}
                      </ExternalLink>
                    </>
                  }
                >
                  <ThemePicker theme={appearance.theme} />
                </SettingsRow>

                <FontSetting kind="ui" fonts={appearance.fonts} />
                <FontSetting kind="code" fonts={appearance.fonts} />
                <FontSetting kind="terminal" fonts={appearance.fonts} />

                <Show when={appearance.zoom.available()}>
                  <SettingsRow
                    title={language.t("settings.appearance.row.zoom.title")}
                    description={language.t("settings.appearance.row.zoom.description")}
                  >
                    <Select
                      data-action="settings-zoom"
                      options={appearance.zoom.options}
                      current={appearance.zoom.current()}
                      placement="bottom-end"
                      gutter={6}
                      value={(level) => String(level)}
                      label={appearance.zoom.label}
                      onSelect={(level) => level && appearance.zoom.select(level)}
                    />
                  </SettingsRow>
                </Show>

                <SettingsRow
                  title={language.t("settings.appearance.row.reduceMotion.title")}
                  description={language.t("settings.appearance.row.reduceMotion.description")}
                >
                  <Select
                    data-action="settings-reduce-motion"
                    options={reduceMotionOptions}
                    current={reduceMotionOptions.find((option) => option.value === appearance.reduceMotion.current())}
                    placement="bottom-end"
                    gutter={6}
                    value={(option) => option.value}
                    label={(option) => language.t(option.label)}
                    onSelect={(option) => option && appearance.reduceMotion.select(option.value)}
                  />
                </SettingsRow>
              </SettingsList>
            </div>
          </div>
        </>
      }
    >
      <div class="settings-tab-body settings-tab-body--sectioned bean-appearance">
        <div class="settings-section">
          <h3 class="settings-section-title">{language.t("settings.desktop.appearance.interface")}</h3>
          <SettingsList>
            <SettingsRow title={language.t("settings.general.row.colorScheme.title")} description="">
              <Select
                data-action="settings-color-scheme"
                options={schemeOptions}
                current={schemeOptions.find((option) => option === appearance.scheme.current())}
                label={(option) => language.t(`theme.scheme.${option}`)}
                onSelect={(option) => option && appearance.scheme.select(option)}
                placement="bottom-end"
                gutter={6}
              />
            </SettingsRow>
            <SettingsRow title={language.t("settings.general.row.theme.title")} description="">
              <ThemePicker theme={appearance.theme} />
            </SettingsRow>
            <Show when={appearance.zoom.available()}>
              <SettingsRow title={language.t("settings.appearance.row.zoom.title")} description="">
                <Select
                  data-action="settings-zoom"
                  options={appearance.zoom.options}
                  current={appearance.zoom.current()}
                  value={(level) => String(level)}
                  label={appearance.zoom.label}
                  onSelect={(level) => level && appearance.zoom.select(level)}
                  placement="bottom-end"
                  gutter={6}
                />
              </SettingsRow>
            </Show>
            <SettingsRow title={language.t("settings.appearance.row.reduceMotion.title")} description="">
              <Switch
                hideLabel
                data-action="settings-reduce-motion"
                checked={
                  appearance.reduceMotion.current() === "system"
                    ? reduced()
                    : appearance.reduceMotion.current() === "on"
                }
                onChange={(checked) => appearance.reduceMotion.select(checked ? "on" : "off")}
              >
                {language.t("settings.appearance.row.reduceMotion.title")}
              </Switch>
            </SettingsRow>
          </SettingsList>
        </div>
        <div class="settings-section">
          <h3 class="settings-section-title">{language.t("settings.desktop.appearance.colors")}</h3>
          <SettingsList>
            <DesktopColorRows appearance={appearance} />
          </SettingsList>
        </div>
        <div class="settings-section">
          <h3 class="settings-section-title">{language.t("settings.desktop.appearance.fonts")}</h3>
          <SettingsList>
            <FontSetting kind="ui" fonts={appearance.fonts} />
            <FontSetting kind="code" fonts={appearance.fonts} />
            <FontSetting kind="terminal" fonts={appearance.fonts} />
          </SettingsList>
        </div>
      </div>
    </Show>
  )
}
