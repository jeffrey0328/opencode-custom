import { Schema } from "effect"

/** The names this computer gives the devices that can reach it, by device id. Only this computer stores them. */
export const VisitorNames = Schema.Struct({ names: Schema.Record(Schema.String, Schema.String) })

export type VisitorNames = typeof VisitorNames.Type

/** A device in the authorized list, as the relay reports it. */
export type Visitor = { readonly id: string; readonly name?: string }

/** What the list shows for a device: this computer's name for it, else the device's own name, else its id. */
export function visitorLabel(visitor: Visitor, names: VisitorNames["names"]) {
  return names[visitor.id] || visitor.name || visitor.id.slice(0, 8)
}

/**
 * The name to keep after the user saves `input` in the rename dialog. Blank, or the device's own name, keeps nothing,
 * so the device shows its own name again.
 */
export function keptName(input: string, deviceName: string | undefined) {
  const name = input.trim()

  if (name === "" || name === deviceName) return undefined

  return name
}

/** The names after `id` takes `name`; `undefined` removes its entry, as restoring the device's name does. */
export function nextNames(names: VisitorNames["names"], id: string, name: string | undefined): VisitorNames["names"] {
  const others = Object.fromEntries(Object.entries(names).filter(([key]) => key !== id))

  return name === undefined ? others : { ...others, [id]: name }
}
