import type { ConfigEntry } from "@opencode/client"

type ConfigInfo = Extract<ConfigEntry, { type: "document" }>["info"]

/**
 * The configuration file that holds a service's entries: the last one that lists any, else the last one that sets the
 * service, else the first. An empty `"mcp": {}` in a project file does not hide the servers the global file lists.
 */
export function serviceConfigFile(entries: readonly ConfigEntry[], service: "mcp" | "plugins" | "skills") {
  const documents = configDocuments(entries)

  return (
    documents.findLast((document) => lists(document.info, service)) ??
    documents.findLast((document) => document.info[service] !== undefined) ??
    documents.at(0)
  )?.path
}

/**
 * The server marks the global root because global and project folders can both be named `.blackbean`.
 * Older servers list global first and use `.opencode` for project roots. Fall back to the session if disabled.
 */
export function globalConfigDirectory(entries: readonly ConfigEntry[], directory: string) {
  const root = entries.find((entry) => entry.type === "directory")

  if (!root) return directory

  if (!root.experimental?.global && /[\\/]\.(?:opencode|blackbean)[\\/]?$/i.test(root.path)) return directory

  return root.path.replace(/[\\/]+$/, "")
}

function configDocuments(entries: readonly ConfigEntry[]) {
  return entries.flatMap((entry) =>
    entry.type === "document" && entry.path !== undefined && /\.jsonc?$/.test(entry.path)
      ? [{ path: entry.path, info: entry.info }]
      : [],
  )
}

function lists(info: ConfigInfo, service: "mcp" | "plugins" | "skills") {
  if (service === "mcp") return Object.keys(info.mcp?.servers ?? {}).length > 0

  return (info[service]?.length ?? 0) > 0
}
