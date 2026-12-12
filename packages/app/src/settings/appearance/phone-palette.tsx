import { hexToRgb, rgbToHex } from "@opencode/ui/theme"
import { createMemo, For, onMount } from "solid-js"
import { createStore } from "solid-js/store"
import { useLanguage } from "@/runtime/i18n/language"

const presets = {
  light: ["#ffffff", "#f4edd8", "#f1f2f4", "#e6f2ed", "#e6effb", "#f0e9fc", "#fce8e5"],
  dark: ["#15140f", "#23211b", "#26272b", "#162d26", "#17233b", "#2a203c", "#371f27"],
  ink: ["#2f855a", "#15878f", "#2563eb", "#7c3aed", "#c02675", "#dc3535", "#c85a00"],
  bright: ["#5fbf8a", "#4ed1d1", "#77a8ff", "#a77cf9", "#f38cc6", "#ff7878", "#f0933a"],
}

function fromHex(hex: string) {
  const rgb = hexToRgb(`#${hex.slice(1)}`)
  const value = Math.max(rgb.r, rgb.g, rgb.b)
  const range = value - Math.min(rgb.r, rgb.g, rgb.b)

  const hue = () => {
    if (!range) return 0

    if (value === rgb.r) return (rgb.g - rgb.b) / range

    if (value === rgb.g) return 2 + (rgb.b - rgb.r) / range

    return 4 + (rgb.r - rgb.g) / range
  }

  return { hue: (hue() * 60 + 360) % 360, saturation: value ? range / value : 0, value }
}

function toHex(color: ReturnType<typeof fromHex>) {
  const channel = (offset: number) => {
    const k = (offset + color.hue / 60) % 6

    return color.value * (1 - color.saturation * Math.max(0, Math.min(k, 4 - k, 1)))
  }

  return rgbToHex(channel(5), channel(3), channel(1))
}

export function PhonePalette(props: {
  color: string
  surface: boolean
  scheme: "light" | "dark"
  onPreview: (color: string) => void
  onCancel: () => void
  onSelect: (color: string) => void
}) {
  const language = useLanguage()
  const [color, setColor] = createStore(fromHex(props.color))
  const hex = createMemo(() => toHex(color))

  const tones = () => {
    if (props.surface) return presets[props.scheme]

    return props.scheme === "dark" ? presets.bright : presets.ink
  }

  let panel: HTMLDivElement | undefined
  onMount(() => panel?.scrollIntoView({ block: "nearest" }))

  const change = (next: Partial<typeof color>, commit: boolean) => {
    setColor(next)

    if (commit) return props.onSelect(hex())

    props.onPreview(hex())
  }

  const drag = (event: PointerEvent & { currentTarget: HTMLDivElement }) => {
    const target = event.currentTarget

    if (!event.isPrimary) return

    if (event.type === "pointercancel") {
      setColor(fromHex(props.color))

      return props.onCancel()
    }

    if (event.type === "pointerdown" && event.button === 0) target.setPointerCapture(event.pointerId)

    if (!target.hasPointerCapture(event.pointerId)) return

    const bounds = target.getBoundingClientRect()
    const x = Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width))
    const y = Math.min(1, Math.max(0, (event.clientY - bounds.top) / bounds.height))

    change(
      target.dataset.axis === "hue" ? { hue: x * 360 } : { saturation: x, value: 1 - y },
      event.type === "pointerup",
    )
  }

  const range = (axis: "hue" | "saturation" | "value") => {
    const scale = axis === "hue" ? 1 : 100

    return (
      <input
        class="sr-only"
        type="range"
        min="0"
        max={axis === "hue" ? 360 : 100}
        value={Math.round(color[axis] * scale)}
        aria-label={language.t(`settings.phone.color.${axis}`)}
        onInput={(event) => change({ [axis]: event.currentTarget.valueAsNumber / scale }, true)}
      />
    )
  }

  return (
    <div ref={panel} class="phone-palette">
      <div class="phone-presets">
        <For each={tones()}>
          {(tone) => (
            <button
              type="button"
              aria-label={language.t("dialog.project.edit.color.select", { color: tone })}
              aria-pressed={hex() === tone}
              style={{ "--tone": tone }}
              onClick={() => change(fromHex(tone), true)}
            />
          )}
        </For>
      </div>
      <div class="phone-spectrum" dir="ltr" style={{ "--hue": `hsl(${color.hue} 100% 50%)` }}>
        <div data-axis="sv" onPointerDown={drag} onPointerMove={drag} onPointerUp={drag} onPointerCancel={drag}>
          {range("saturation")}
          {range("value")}
          <i style={{ left: `${color.saturation * 100}%`, top: `${(1 - color.value) * 100}%`, background: hex() }} />
        </div>
        <div data-axis="hue" onPointerDown={drag} onPointerMove={drag} onPointerUp={drag} onPointerCancel={drag}>
          {range("hue")}
          <i style={{ left: `${(color.hue / 360) * 100}%`, top: "50%", background: "var(--hue)" }} />
        </div>
      </div>
    </div>
  )
}
