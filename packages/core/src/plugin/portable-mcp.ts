export * as PluginPortableMcp from "./portable-mcp.js"

import { Mcp } from "@opencode/schema/mcp"
import { Option, Schema } from "effect"
import { readFile } from "node:fs/promises"
import path from "path"

const Json = Schema.fromJsonString(Schema.Unknown)
const decode = Schema.decodeUnknownOption(Json)
const decodeServer = Schema.decodeUnknownOption(Mcp.ServerConfig)

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/**
 * The MCP servers a portable plugin's `mcp.json` and `.mcp.json` configure, keyed by name. A same-named entry in
 * `mcp.json` wins outright, even when it is unqualified. Each entry is checked on its own: a bad one is left out and
 * the others still load. Never throws.
 */
export async function servers(directory: string): Promise<Record<string, Mcp.ServerConfig>> {
  const primary = await entries(path.join(directory, "mcp.json"))
  const secondary = await entries(path.join(directory, ".mcp.json"))
  return Object.fromEntries(
    Object.entries({ ...secondary, ...primary }).flatMap(([name, entry]) => {
      const config = Option.getOrUndefined(decodeServer(portable(directory, entry)))
      return name.length > 0 && config ? [[name, config]] : []
    }),
  )
}

async function entries(file: string): Promise<Record<string, unknown>> {
  const text = await readFile(file, "utf8").catch(() => undefined)
  if (text === undefined) return {}
  const value = Option.getOrUndefined(decode(text))
  if (!isObject(value) || !isObject(value.mcpServers)) return {}
  return value.mcpServers
}

// Resolves the package-relative paths of one entry. Returns undefined when the entry must be skipped; anything
// else is left for the schema to decode.
function portable(root: string, entry: unknown): unknown {
  if (!isObject(entry)) return undefined
  if (entry.type === "remote") {
    if (typeof entry.url !== "string" || !URL.canParse(entry.url)) return undefined
    return ["http:", "https:"].includes(new URL(entry.url).protocol) ? entry : undefined
  }
  if (entry.type !== "local") return undefined
  const command = entry.command
  if (!Array.isArray(command) || command.length === 0) return undefined
  if (command.some((item) => typeof item !== "string" || item === "")) return undefined
  const resolved = command.map((item: string) => (/^\.\.?([\\/]|$)/.test(item) ? within(root, item) : item))
  if (resolved.some((item) => item === undefined)) return undefined
  if (entry.cwd === undefined) return { ...entry, command: resolved }
  const cwd = typeof entry.cwd === "string" ? within(root, entry.cwd) : undefined
  return cwd === undefined ? undefined : { ...entry, command: resolved, cwd }
}

function within(root: string, item: string) {
  const resolved = path.resolve(root, item)
  const relative = path.relative(root, resolved)
  const inside = relative === "" || (relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))
  return inside ? resolved : undefined
}
