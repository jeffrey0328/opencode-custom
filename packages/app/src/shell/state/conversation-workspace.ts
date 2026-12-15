import { Schema } from "effect"
import type { Accessor } from "solid-js"
import { Persistence } from "@/runtime/persistence/schema"
import { Persist, persisted } from "@/runtime/persistence/storage"
import type { Platform } from "@/runtime/platform/platform"

const Entry = Persistence.struct({
  left: Persistence.optional(Schema.Finite),
  right: Persistence.optional(Schema.Finite),
  leftOpen: Persistence.optional(Schema.Boolean),
  rightOpen: Persistence.optional(Schema.Boolean),
  tool: Persistence.optional(Schema.String),
  tabs: Persistence.optional(Persistence.array(Schema.String)),
})

const Workspaces = Persistence.struct({ entries: Persistence.record(Entry) })

// The layout bounds the panel by the room the chat panel needs; this ceiling only keeps a stored width finite.
const RIGHT_MAX = 4096

export function createConversationWorkspace(
  key: Accessor<string | undefined>,
  defaultLeftOpen: Accessor<boolean>,
  platform: Platform,
  defaultRightOpen: Accessor<boolean> = () => false,
) {
  const [store, setStore, , ready] = persisted(
    Persist.global("conversation-workspace"),
    Workspaces,
    { entries: {} },
    platform,
  )

  const listeners = new Set<(key: string | undefined) => void>()

  const entry = () => {
    const id = key()

    return id ? store.entries[id] : undefined
  }

  const update = (value: Partial<typeof Entry.Type>) => {
    const id = key()

    if (!id || !ready()) return
    setStore("entries", id, (previous) => ({ ...previous, ...value }))
  }

  const width = (value: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(value)))

  return {
    ready,
    key,
    left: () => width(entry()?.left ?? 278, 240, 388),
    right: () => width(entry()?.right ?? 404, 304, RIGHT_MAX),
    leftOpen: () => entry()?.leftOpen ?? defaultLeftOpen(),
    rightOpen: () => entry()?.rightOpen ?? defaultRightOpen(),
    tool: () => entry()?.tool,
    tabs: () => entry()?.tabs ?? [],
    setLeft: (value: number) => {
      if (Number.isFinite(value)) update({ left: width(value, 240, 388) })
    },
    setRight: (value: number) => {
      if (Number.isFinite(value)) update({ right: width(value, 304, RIGHT_MAX) })
    },
    setLeftOpen: (value: boolean) => update({ leftOpen: value }),
    setRightOpen: (value: boolean) => update({ rightOpen: value }),
    setTool: (value: string | undefined) => update({ tool: value }),
    setTabs: (value: readonly string[]) => update({ tabs: [...value] }),
    openPage: (page: string | undefined) => {
      if (!listeners.size) return false
      listeners.forEach((open) => open(page))

      return true
    },
    onOpenPage: (open: (key: string | undefined) => void) => {
      listeners.add(open)

      return () => {
        listeners.delete(open)
      }
    },
  }
}
