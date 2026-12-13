import { Schema } from "effect"
import { Persist, persisted } from "@/runtime/persistence/storage"
import { Persistence } from "@/runtime/persistence/schema"

const PageVisibility = Persistence.struct({ hidden: Schema.Record(Schema.String, Schema.Boolean) })

export function createPageVisibility() {
  const [state, setState] = persisted(
    { ...Persist.global("plugin.page-visibility"), sync: true },
    PageVisibility,
    { hidden: {} },
  )

  return {
    visible: (key: string) => state.hidden[key] !== true,
    setVisible: (key: string, visible: boolean) => setState("hidden", (hidden) => ({ ...hidden, [key]: !visible })),
  }
}
