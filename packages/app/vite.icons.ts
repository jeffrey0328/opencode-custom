import { readFileSync } from "node:fs"
import type { Plugin } from "vite"
import manifest from "./manifest.json" with { type: "json" }

export function icons(channel: string, mode?: string): Plugin {
  const phone = mode === "relay"
  const selected = phone || channel === "prod" ? "prod" : channel === "beta" ? "beta" : "dev"
  const identity = selected === "prod" ? manifest : { ...manifest, name: "OpenCode", short_name: "OpenCode" }
  const prefix = `icons/${selected}`
  const touch = phone ? "phone/apple-touch-icon.png" : "apple-touch-icon.png"

  // Android zooms the maskable artwork before cropping it to the launcher's shape.
  const launcher = manifest.icons.map((icon) => ({
    ...icon,
    src: phone ? `/phone/${icon.purpose}-${icon.sizes}.png` : icon.src,
  }))

  const sources = new Map([
    ["favicon.ico", "icon.ico"],
    ["apple-touch-icon.png", "ios/AppIcon-60x60@3x.png"],
    ["web-app-manifest-192x192.png", "android/mipmap-xxxhdpi/ic_launcher.png"],
    ["web-app-manifest-512x512.png", "icon.png"],
  ])

  const paths = new Set(["favicon.ico", touch, ...launcher.map((icon) => icon.src.slice(1))])

  const iconFiles = Array.from(paths, (name) => ({
    fileName: `${prefix}/${name}`,
    source: readFileSync(new URL(`../desktop/icons/${selected}/${sources.get(name) ?? name}`, import.meta.url)),
    type: name.endsWith(".ico") ? "image/x-icon" : "image/png",
  }))

  // Vite's resolved `base`, such as `/opencode/` for `vite build --base=/opencode/`.
  let base = "/"

  const webManifest = () => ({
    fileName: "site.webmanifest",
    source: JSON.stringify({
      ...identity,
      id: base,
      start_url: base,
      scope: base,
      icons: launcher.map((icon) => ({ ...icon, src: `${base}${prefix}${icon.src}` })),
    }),
    type: "application/manifest+json",
  })

  const files = () => [...iconFiles, webManifest()]

  return {
    name: "opencode-app:icons",
    configResolved(config) {
      base = config.base
    },
    generateBundle() {
      files().forEach((file) => this.emitFile({ type: "asset", fileName: file.fileName, source: file.source }))
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const file = files().find((file) => `${base}${file.fileName}` === request.url?.split("?")[0])

        if (!file) return next()
        response.setHeader("Content-Type", file.type)
        response.end(file.source)
      })
    },
    transformIndexHtml: {
      order: "pre",
      handler(html) {
        return html
          .replace("%OPENCODE_APP_NAME%", identity.name)
          .replace("%OPENCODE_SHORT_NAME%", identity.short_name)
          .replace("%OPENCODE_FAVICON%", `${base}${prefix}/favicon.ico`)
          .replace("%OPENCODE_APPLE_TOUCH_ICON%", `${base}${prefix}/${touch}`)
      },
    },
  }
}
