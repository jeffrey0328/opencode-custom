import { readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { powerSaveBlocker } from "electron"
import { Schema } from "effect"
import { builtinMainContext } from "@opencode/plugin/gui/builtin"
import type { Plugin } from "@opencode/plugin/gui/main"
import { Pairing } from "./contract"
import { phoneRelay } from "./phone-relay"

const setup: Plugin.MainSetup = (ctx) => {
  const stored = builtinMainContext(ctx).storage.store("keepScreenActive", {
    schema: Schema.Boolean,
    initial: false,
    from: { state: ["opencode.settings", "keepScreenActive"] },
  })

  const enabled = ctx.storage.store("phoneRelay", { schema: Schema.Boolean, initial: false })

  const relay = phoneRelay({
    entry: "https://agent.jeffrey-hub-private.com/opencode/",
    key: () => readFileSync(join(homedir(), ".local", "share", "opencode-phone", "device.key"), "utf8").trim(),
    endpoint: () => ctx.serverEndpoints.get("sidecar"),
  })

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
    screenActive,
    setScreenActive: (active) => {
      screen(active)
      stored.set(active)
    },
  })
}

export default setup
