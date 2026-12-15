import { Schema } from "effect"
import { Persist, persisted } from "@/runtime/persistence/storage"
import { Persistence } from "@/runtime/persistence/schema"

// `hidden` held per-page switches before visibility was keyed by plugin; it is kept so stored values still decode.
const PageVisibility = Persistence.struct({
  hidden: Schema.Record(Schema.String, Schema.Boolean),
  plugins: Schema.Record(Schema.String, Schema.Boolean),
})

export function createPageVisibility() {
  const [state, setState] = persisted(
    { ...Persist.global("plugin.page-visibility"), sync: true },
    PageVisibility,
    { hidden: {}, plugins: {} },
  )

  return {
    visiblePlugin: (pluginId: string) => state.plugins[pluginId] !== true,
    setPluginVisible: (pluginId: string, visible: boolean) =>
      setState("plugins", (plugins) => ({ ...plugins, [pluginId]: !visible })),
  }
}
