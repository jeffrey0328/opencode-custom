import type { ConfigEntry, ExperimentalConfigUpdateInput } from "@opencode/client/promise"
import type { ConfigProvider } from "@opencode/schema/config/provider"
import { connectionModels } from "./model-parameters"
import type { CustomProviderInfo } from "./custom"

type ProviderPatch = NonNullable<NonNullable<ExperimentalConfigUpdateInput["providers"]>[string]>

/**
 * The saved branch one connection's provider keeps under `experimental.connection_models`: the models it lists,
 * their definitions, and the address it uses. A connection without one predates scoped model lists.
 */
export type ConnectionBranch = {
  readonly list: Readonly<Record<string, ConfigProvider.ModelEntry>>
  readonly models: NonNullable<ProviderPatch["models"]>
  readonly baseURL: string | undefined
}

/** The old connection's branch for one provider, or undefined when it never had one (a legacy connection). */
export function connectionTakeoverBranch(
  entries: readonly ConfigEntry[],
  credentialID: string,
  providerID: string,
): ConnectionBranch | undefined {
  const scoped = connectionModels(entries, credentialID, providerID)

  if (!scoped) return

  return {
    list: scoped.list ?? {},
    // SAFETY: the configuration's model definitions and the config patch's are JSON-identical records; their
    // generated types differ only in how optional index values are spelled, so the cast changes no runtime value.
    models: (scoped.models ?? {}) as ConnectionBranch["models"],
    baseURL: scoped.base_url,
  }
}

/**
 * The config patch that hands one connection's branch to its replacement credential, with the server's write
 * semantics: the list and address land on the new credential's branch, and a custom provider's model definitions
 * travel with a `providers` patch, which the server folds into that branch while the provider entry keeps its own
 * models and address.
 */
export function connectionTakeoverPatch(input: {
  readonly providerID: string
  readonly credentialID: string
  readonly branch: ConnectionBranch
  readonly definition: CustomProviderInfo | undefined
}): ExperimentalConfigUpdateInput {
  const { providerID, credentialID, branch, definition } = input

  return {
    providers: definition
      ? {
          [providerID]: {
            ...definition,
            models: branch.models,
            settings:
              branch.baseURL === undefined
                ? definition.settings
                : { ...definition.settings, baseURL: branch.baseURL },
          },
        }
      : undefined,
    experimental: {
      model_credential: credentialID,
      model_list: { [providerID]: branch.list },
      model_base_url: branch.baseURL,
    },
  }
}