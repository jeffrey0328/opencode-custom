import { produce } from "solid-js/store"
import { useServerSDK } from "@/runtime/server/client"
import { useGlobal } from "@/runtime/server/runtime"
import { ScopedKey } from "@/runtime/server/scope"

/** Display names follow the same server and provider identity as the model preferences. */
export function useProviderNames() {
  const sdk = useServerSDK()
  const models = useGlobal().models
  const key = (id: string) => ScopedKey.from(sdk.scope, id)
  const alias = (id: string) => models.store.providerNames?.[key(id)]

  return {
    alias,
    label: (id: string, fallback: string) => alias(id) ?? fallback,
    save(id: string, value: string) {
      const name = value.trim()
      const current = models.store.providerNames
      const target = key(id)

      if (!name) {
        if (!current?.[target]) return
        models.set(produce((state) => {
          if (state.providerNames) delete state.providerNames[target]
        }))

        return
      }

      models.set("providerNames", { [target]: name })
    },
  }
}
