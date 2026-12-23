import { Schema } from "effect"
import { deviceName } from "./paths"

// The names this phone gives its computers, keyed by computer id. They stay on this phone: the relay and the
// computer only ever see the name the computer gave itself.
export const DeviceNames = Schema.Record(Schema.String, Schema.String)

export type DeviceNames = typeof DeviceNames.Type

// This phone's own name, sent with each pairing request. An empty name means it has not been chosen yet.
export const PhoneName = Schema.Struct({ name: Schema.String })

export type PhoneName = typeof PhoneName.Type

/** The phone's name when it has none yet: the browser's device model, else the name the user agent implies. */
export function defaultPhoneName(model: string | undefined, userAgent: string) {
  return model?.trim() || deviceName(userAgent)
}

type Device = { id: string; name: string }

/** The name the phone shows: the one chosen here, or the computer's own name while none was chosen. */
export function nameFor(names: DeviceNames, device: Device) {
  return names[device.id] ?? device.name
}

/** Saves `value` as the name; a blank name or the computer's own name saves nothing, so the name follows the computer. */
export function withName(names: DeviceNames, device: Device, value: string): DeviceNames {
  const name = value.trim()

  if (!name || name === device.name) return withoutName(names, device.id)

  return { ...names, [device.id]: name }
}

export function withoutName(names: DeviceNames, id: string): DeviceNames {
  return Object.fromEntries(Object.entries(names).filter(([key]) => key !== id))
}
