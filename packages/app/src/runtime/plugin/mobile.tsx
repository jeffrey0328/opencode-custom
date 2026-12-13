import { createMemo } from "solid-js"
import { Panel, type PanelTab } from "@opencode/plugin/gui"
import { usePluginHost } from "./host"
import { panelKey } from "./panel-keys"
import type { RegionEntry } from "./panels"

export type MobileEntry = RegionEntry & { readonly mobile: NonNullable<Panel["mobile"]> }

/** Panels that offer a narrow-screen view, keyed `${plugin}:${panel id}`. */
export function createMobileViews() {
  const host = usePluginHost()

  const entries = createMemo(() =>
    host.items(Panel).flatMap((item): MobileEntry[] => {
      const mobile = item.value.mobile

      if (!mobile) return []
      const tab: PanelTab = { id: item.value.id, title: mobile.title }

      return [{ key: panelKey(item.plugin, item.value.id), plugin: item.plugin, tab, provider: item.value, mobile }]
    }),
  )

  return {
    entries,
    find: (key: string) => entries().find((entry) => entry.key === key),
  }
}
