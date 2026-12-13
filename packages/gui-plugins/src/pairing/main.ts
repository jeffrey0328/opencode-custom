import { readFileSync } from "node:fs"
import { homedir, hostname } from "node:os"
import { join } from "node:path"
import { powerSaveBlocker, safeStorage } from "electron"
import { Schema } from "effect"
import { builtinMainContext } from "@opencode/plugin/gui/builtin"
import type { Plugin } from "@opencode/plugin/gui/main"
import { Computer, Computers, Pairing } from "./contract"
import { computerConnections } from "./computers"
import { phoneRelay } from "./phone-relay"

const setup: Plugin.MainSetup = (ctx) => {
  const stored = builtinMainContext(ctx).storage.store("keepScreenActive", {
    schema: Schema.Boolean,
    initial: false,
    from: { state: ["opencode.settings", "keepScreenActive"] },
  })

  const enabled = ctx.storage.store("phoneRelay", { schema: Schema.Boolean, initial: false })

  const entry = "https://agent.jeffrey-hub-private.com/opencode/"

  const relay = phoneRelay({
    entry,
    key: () => readFileSync(join(homedir(), ".local", "share", "opencode-phone", "device.key"), "utf8").trim(),
    endpoint: () => ctx.serverEndpoints.get("sidecar"),
  })

  const grant = ctx.storage.store("visitor", { schema: Schema.String, initial: "" })
  const saved = ctx.storage.store("computers", { schema: Schema.Array(Computer), initial: [] })

  const connections = computerConnections({
    entry,
    name: hostname(),
    signal: ctx.signal,
    read: () => (grant.value ? safeStorage.decryptString(Buffer.from(grant.value, "base64")) : ""),
    write: (value) => grant.set(safeStorage.encryptString(value).toString("base64")),
    devices: () => saved.value,
    save: (devices) => saved.set(devices),
    changed: () => provider.changed(),
  })

  const provider = ctx.provide(Computers, {
    state: connections.state,
    join: (link, caller) => connections.join(link, caller.signal),
    remove: (id, caller) => connections.remove(id, caller.signal),
    refresh: (_, caller) => connections.refresh(caller.signal),
  })

  if (grant.value) void connections.refresh(ctx.signal).catch(() => undefined)

  let blocker: number | undefined
  const screenActive = () => blocker !== undefined && powerSaveBlocker.isStarted(blocker)

  function screen(active: boolean) {
    if (active && !screenActive()) blocker = powerSaveBlocker.start("prevent-display-sleep")

    if (!active && blocker !== undefined) {
      if (screenActive()) powerSaveBlocker.stop(blocker)
      blocker = undefined
    }
  }

  ctx.onCleanup(() => {
    relay.disconnect()
    screen(false)
  })
  screen(stored.value)

  // The device key belongs to this installation, not to the app preferences restored from another computer.
  if (enabled.value && !relay.start()) enabled.set(false)

  ctx.provide(Pairing, {
    remote: () => enabled.value,
    setRemote: (active) => {
      if (active && !relay.start()) throw new Error("This computer needs a phone relay device key")

      if (!active) relay.disconnect()
      enabled.set(active)
    },
    address: relay.address,
    invite: (_, caller) => relay.invite(caller.signal),
    visitors: relay.visitors,
    revokeVisitor: relay.revokeVisitor,
    screenActive,
    setScreenActive: (active) => {
      screen(active)
      stored.set(active)
    },
  })
}

export default setup
