export type DesktopColorMode = "light" | "dark"

export type DesktopColorKey = "primary" | "background" | "highlight" | "warning"

export type DesktopColors = Record<DesktopColorMode, Record<DesktopColorKey, string>>

export function defaultDesktopColors(): DesktopColors {
  return {
    light: { primary: "#f1f2f4", background: "#ffffff", highlight: "#3b3b3b", warning: "#c85a00" },
    dark: { primary: "#23211b", background: "#15140f", highlight: "#5fbf8a", warning: "#f0933a" },
  }
}

export function setDesktopColor(
  colors: DesktopColors,
  mode: DesktopColorMode,
  key: DesktopColorKey,
  value: string,
): DesktopColors {
  return { ...colors, [mode]: { ...colors[mode], [key]: value } }
}

/** Black or white, whichever reads better on the colour: the text and icons drawn on a coloured surface. */
export function readableOn(hex: string) {
  const linear = (start: number) => {
    const value = parseInt(hex.slice(start, start + 2), 16) / 255

    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }

  const luminance = 0.2126 * linear(1) + 0.7152 * linear(3) + 0.0722 * linear(5)

  return luminance > 0.179 ? "#000000" : "#ffffff"
}
