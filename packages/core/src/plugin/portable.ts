export * as PluginPortable from "./portable.js"

import { Option, Schema } from "effect"
import { readFile } from "node:fs/promises"
import path from "path"

export type Kind = "standard" | "blackbean" | "codex" | "claude"

export interface Manifest {
  readonly name: string
  readonly version?: string
  readonly file: string
  readonly kind: Kind
}

// The recognized plugin-manifest locations, highest priority first. The standard root file names itself with a
// `$schema` from the community schema set; the other three come from the tool directories that share this layout.
const locations: readonly { readonly file: string; readonly kind: Kind }[] = [
  { file: "plugin.json", kind: "standard" },
  { file: ".blackbean-plugin/plugin.json", kind: "blackbean" },
  { file: ".codex-plugin/plugin.json", kind: "codex" },
  { file: ".claude-plugin/plugin.json", kind: "claude" },
]

const standard = "https://agent-plugins.org/schemas/"
const Json = Schema.fromJsonString(Schema.Unknown)
const decode = Schema.decodeUnknownOption(Json)

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const nonEmpty = (value: unknown): string | undefined =>
  typeof value === "string" && value.length > 0 ? value : undefined

/**
 * The first recognized manifest in `directory`, or undefined when none qualifies. A location that exists decides
 * alone: when it is present but unqualified (not JSON, not an object, missing a name or version) later locations
 * are not considered, so a broken `.codex-plugin` keeps a valid `.claude-plugin` from being read. Never throws.
 */
export async function manifest(directory: string): Promise<Manifest | undefined> {
  for (const location of locations) {
    const file = path.join(directory, location.file)
    const text = await readFile(file, "utf8").catch(() => undefined)
    if (text === undefined) continue
    const value = Option.getOrUndefined(decode(text))
    if (location.kind === "standard") {
      // Without the standard schema the root file counts as absent, so the next location decides.
      if (!isObject(value)) continue
      const schema = value.$schema
      if (typeof schema !== "string" || !schema.startsWith(standard)) continue
      const name = nonEmpty(value.name)
      return name ? { name, version: schema, file, kind: location.kind } : undefined
    }
    if (!isObject(value)) return undefined
    const name = nonEmpty(value.name)
    const version = nonEmpty(value.version)
    return name && version ? { name, version, file, kind: location.kind } : undefined
  }
  return undefined
}
