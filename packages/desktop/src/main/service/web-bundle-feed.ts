export * as WebBundleFeed from "./web-bundle-feed"

import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"

// The background service refreshes the phone web bundle (WebBundle) from the update site feed it receives
// as OPENCODE_WEB_BUNDLE_FEED. The URL is the update site's own address, never a new one: shipped builds
// carry it in the packaged app-update.yml the updater reads, and `-local.` stamped dev builds read the
// machine-local update-feed-url override, the same two sources the updater uses. With neither source the
// env var stays unset and WebBundle is inert, as it is for a non-desktop CLI.

// A self-hosted feed must be https; the trailing slash keeps `web/web.json` resolution inside the feed path.
export function feedFrom(value: string | undefined) {
  if (!value) return undefined
  const url = URL.parse(value.trim())

  if (url?.protocol !== "https:") return undefined

  return url.href.endsWith("/") ? url.href : `${url.href}/`
}

// electron-builder writes app-update.yml as flat `key: value` lines; the generic provider's feed is `url`.
export function feedFromManifest(text: string) {
  const line = text.split(/\r?\n/).find((item) => item.trimStart().startsWith("url:"))

  return line === undefined ? undefined : feedFrom(line.slice(line.indexOf(":") + 1))
}

// Mirrors the updater's channel rules: shipped builds use the packaged manifest, only `-local.` stamped
// dev builds read the machine-local override file.
export function select(input: {
  readonly packaged: boolean
  readonly version: string
  readonly manifest?: string
  readonly feedFile?: string
}) {
  if (input.packaged) return feedFromManifest(input.manifest ?? "")

  return input.version.includes("-local.") ? feedFrom(input.feedFile) : undefined
}

const readOptional = (file: string) => (existsSync(file) ? readFileSync(file, "utf8") : undefined)

export function resolve(packaged: boolean, version: string) {
  const manifest =
    packaged && process.resourcesPath ? readOptional(join(process.resourcesPath, "app-update.yml")) : undefined

  const feedFile = version.includes("-local.")
    ? readOptional(join(process.env.LOCALAPPDATA ?? "", "ai.opencode.desktop", "update-feed-url"))
    : undefined

  return select({ packaged, version, manifest, feedFile })
}