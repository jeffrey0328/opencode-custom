import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir, hostname } from "node:os"
import { dirname, join } from "node:path"
import { powerSaveBlocker, safeStorage } from "electron"
import { Schema } from "effect"
import { builtinMainContext } from "@opencode/plugin/gui/builtin"
import type { Plugin } from "@opencode/plugin/gui/main"
import type { RemoteFailure } from "./contract"
import { Computer, Computers, Pairing } from "./contract"
import { computerConnections } from "./computers"
import { enrollDevice } from "./enroll"
import { phoneRelay } from "./phone-relay"

const KEY_FILE = join(homedir(), ".local", "share", "opencode-phone", "device.key")

const KEY = /^[a-zA-Z0-9_-]{43}$/

/** The connection gets its window before the page's own change timeout ends the attempt. */
const CONNECT_TIMEOUT_MS = 8_000

const setup: Plugin.MainSetup = (ctx) => {
  const stored = builtinMainContext(ctx).storage.store("keepScreenActive", {
    schema: Schema.Boolean,
    initial: false,
    from: { state: ["opencode.settings", "keepScreenActive"] },
  })

  const enabled = ctx.storage.store("phoneRelay", { schema: Schema.Boolean, initial: false })

  const entry = "https://agent.jeffrey-hub-private.com/opencode/"

  // The hub turned this credential away; register a new one before the next connection attempt.
  let revoked = false

  const relay = phoneRelay({
    entry,
    key: () => readFileSync(KEY_FILE, "utf8").trim(),
    endpoint: () => ctx.serverEndpoints.get("sidecar"),
    onRevoked: () => {
      revoked = true
      pairingProvider.emit("revoked", null)
    },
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

  function storedKey() {
    if (!existsSync(KEY_FILE)) return undefined

    const key = readFileSync(KEY_FILE, "utf8").trim()

    return KEY.test(key) ? key : undefined
  }

  /**
   * The relay needs a credential this installation can use. Registers one through the open endpoint when the key
   * file is missing, malformed or revoked, then starts the connection and waits for it, so turning remote access
   * on answers with the reason it failed instead of leaving the page to poll a socket that will never connect.
   */
  async function connect(signal: AbortSignal): Promise<RemoteFailure | undefined> {
    signal.throwIfAborted()

    if (revoked || storedKey() === undefined) {
      const enrolled = await enrollDevice(entry, hostname(), signal)

      if (!enrolled.ok) return enrolled.reason
      mkdirSync(dirname(KEY_FILE), { recursive: true })
      writeFileSync(KEY_FILE, enrolled.code)
      // The key belongs to this installation; keep it owner-only.
      chmodSync(KEY_FILE, 0o600)
      revoked = false
    }

    if (!relay.start()) return "relay-unavailable"

    try {
      await relay.waitConnected(AbortSignal.any([signal, AbortSignal.timeout(CONNECT_TIMEOUT_MS)]))

      return undefined
    } catch {
      return revoked ? "revoked" : "relay-unavailable"
    }
  }

  // One registration and connection at a time, so two windows turning remote access on share one attempt.
  let ensuring: Promise<RemoteFailure | undefined> | undefined

  function ensureRelay(signal: AbortSignal) {
    const request = (ensuring ?? Promise.resolve()).then(() => connect(signal))
    ensuring = request.catch(() => undefined)

    return request
  }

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

  const pairingProvider = ctx.provide(Pairing, {
    remote: () => enabled.value,
    setRemote: async (active, caller) => {
      if (!active) {
        relay.disconnect()
        enabled.set(false)

        return "ok"
      }

      const failed = await ensureRelay(caller.signal)

      if (failed) return { failed }

      enabled.set(true)

      return "ok"
    },
    address: relay.address,
    invite: async (_, caller) => {
      const failed = await ensureRelay(caller.signal)

      if (failed) return { failed }

      return relay.invite(caller.signal)
    },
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