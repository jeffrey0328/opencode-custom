import { createMemo } from "solid-js"
import { Page } from "@opencode/plugin/gui"
import { usePluginHost } from "./host"

/** The full pages plugins contribute, found by their plugin and page id. */
export function createPluginPages() {
  const host = usePluginHost()
  const items = createMemo(() => host.items(Page))

  return {
    /** The page one plugin contributed under `id`, or undefined when it has none. */
    find: (plugin: string, id: string) => items().find((item) => item.plugin === plugin && item.value.id === id),
  }
}
