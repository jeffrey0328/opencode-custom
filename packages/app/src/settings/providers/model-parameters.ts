import type { ConfigEntry } from "@opencode/client/promise"
import type { ConfigProvider } from "@opencode/schema/config/provider"
import { comparablePath, getDirectory } from "@opencode/util/path"

type Parameters = ConfigProvider.ModelParameters

export function modelParameters(
  manual: Parameters | undefined,
  personal: Parameters | undefined,
  discovered: Parameters | undefined,
  builtin: Parameters | undefined,
): Parameters {
  const sources = [manual, personal, discovered, builtin]
  const first = <K extends keyof Parameters>(key: K) => sources.find((source) => source?.[key] !== undefined)?.[key]

  return {
    name: first("name"),
    context: first("context"),
    output: first("output"),
    input: first("input"),
    levels: first("levels"),
  }
}

function globalSettings(entries: readonly ConfigEntry[]) {
  const root = entries.find((entry) => entry.type === "directory" && entry.experimental?.global)

  if (root?.type === "directory") {
    const directory = comparablePath(root.path)

    return entries.flatMap((entry) =>
      entry.type === "document" &&
      entry.path &&
      comparablePath(getDirectory(entry.path)) === directory &&
      entry.info.experimental
        ? [entry.info.experimental]
        : [],
    )
  }

  // Older servers only identify the end of the global section.
  const end = entries.findIndex((entry) => entry.type === "directory")

  return (end < 0 ? entries : entries.slice(0, end)).flatMap((entry) =>
    entry.type === "document" && entry.info.experimental ? [entry.info.experimental] : [],
  )
}

export function parameterLibrary(entries: readonly ConfigEntry[]): Readonly<Record<string, Parameters>> {
  return Object.fromEntries(
    globalSettings(entries).flatMap((settings) => Object.entries(settings.model_parameters ?? {})),
  )
}

export function connectionModels(
  entries: readonly ConfigEntry[],
  credentialID: string | undefined,
  providerID: string,
) {
  if (!credentialID) return

  return globalSettings(entries)
    .map((settings) => settings.connection_models?.[credentialID]?.[providerID])
    .findLast((record) => record !== undefined)
}

export function modelList(entries: readonly ConfigEntry[]): ConfigProvider.ModelList {
  const lists = globalSettings(entries).flatMap((settings) => Object.entries(settings.model_list ?? {}))

  return Object.fromEntries(
    Array.from(
      Map.groupBy(lists, ([provider]) => provider),
      ([provider, group]) => [provider, Object.fromEntries(group.flatMap(([, items]) => Object.entries(items)))],
    ),
  )
}
