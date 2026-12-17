import type { Computer } from "./contract"
import { desktopBridge } from "./desktop-bridge"
import { desktopClient } from "./desktop-client"

type Devices = readonly (typeof Computer.Type)[]

/** One main-process inventory for all windows. Network failures leave the last known computers routable. */
export function computerConnections(options: {
  entry: string
  name: string
  signal: AbortSignal
  read: () => string
  write: (value: string) => void
  devices: () => Devices
  save: (devices: Devices) => void
  changed: () => void
}) {
  const client = desktopClient(options)
  let endpoint: Awaited<ReturnType<typeof desktopBridge>> | undefined
  let queue = Promise.resolve()

  // A pair can rotate the grant. No other window may read or change that grant mid-operation.
  const run = (caller: AbortSignal, operation: (signal: AbortSignal) => Promise<void>, timeoutMs = 25_000) => {
    const signal = AbortSignal.any([options.signal, caller, AbortSignal.timeout(timeoutMs)])

    const request = queue.then(async () => {
      signal.throwIfAborted()

      if (!endpoint) {
        endpoint = await desktopBridge({
          entry: options.entry,
          signal: options.signal,
          read: options.read,
          allowed: (id) => options.devices().some((device) => device.id === id),
        })
        options.signal.throwIfAborted()
        options.changed()
      }

      signal.throwIfAborted()

      return operation(signal)
    })

    queue = request.catch(() => undefined)

    return request
  }

  const sync = async (signal: AbortSignal) => {
    const devices = await client.list(signal)
    options.signal.throwIfAborted()
    options.save(devices.map((device) => ({ id: device.id, name: device.name })))
    options.changed()
  }

  return {
    state: () => ({ devices: options.devices(), endpoint }),
    refresh: (signal: AbortSignal) => run(signal, sync),
    // A join waits for the other computer's confirmation, which takes as long as its approval window.
    join: (link: string, caller: AbortSignal) =>
      run(
        caller,
        async (signal) => {
          await client.pair(link, signal)
          // The invitation was consumed. Finish reconciling the inventory even if the dialog just closed.
          await sync(AbortSignal.any([options.signal, AbortSignal.timeout(10_000)]))
        },
        90_000,
      ),
    remove: (id: string, caller: AbortSignal) =>
      run(caller, async (signal) => {
        if (!options.devices().some((device) => device.id === id)) return
        await client.remove(id, signal)
        options.signal.throwIfAborted()
        options.save(options.devices().filter((device) => device.id !== id))
        options.changed()
      }),
  }
}
