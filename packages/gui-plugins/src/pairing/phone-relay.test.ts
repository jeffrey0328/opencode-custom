import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { afterAll, beforeAll, expect, test } from "bun:test"
import type { ServerEndpoint } from "@opencode/plugin/gui/main"
import { hub } from "../../../../services/relay/hub"
import { directory } from "../../../../services/relay/store"
import { phoneRelay } from "./phone-relay"

const CODE = /^[a-zA-Z0-9_-]{43}$/

// The relay connection runs in Electron's main process: use the runtime's own fetch and Response, not happy-dom's.
beforeAll(() => GlobalRegistrator.unregister())

afterAll(() => GlobalRegistrator.register())

// The relay answers a `pair` frame with a link under its own base; phoneRelay only accepts one under its entry.
function endpoint(): ServerEndpoint {
  return { id: "sidecar", url: "http://127.0.0.1:1", headers: {}, sameMachine: true }
}

test("invite resolves with the relay's single-use code", async () => {
  const db = directory(":memory:")
  const accessCode = db.enroll("desktop")
  let relay = hub({ db, base: new URL("http://127.0.0.1/"), port: 0 })
  // Rebind on the same port with the entry as the base, so the hub's pair link passes phoneRelay's origin check.
  const entry = `http://127.0.0.1:${relay.port}/`
  await relay.stop(true)
  relay = hub({ db, base: new URL(entry), port: Number(new URL(entry).port) })

  const pairing = phoneRelay({ entry, key: () => accessCode, endpoint })

  try {
    expect(pairing.start()).toBe(true)
    await pairing.waitConnected(AbortSignal.timeout(5_000))
    const invitation = await pairing.invite(AbortSignal.timeout(5_000))

    expect(CODE.test(invitation.code)).toBe(true)
    expect(invitation.expires_in).toBe(120)

    const redeemed = await fetch(new URL("/hub/pair", relay.url), {
      method: "POST",
      headers: { origin: relay.url.origin, "content-type": "application/json" },
      body: JSON.stringify({ code: invitation.code }),
    })

    expect(redeemed.status).toBe(204)
  } finally {
    pairing.disconnect()
    await relay.stop(true)
    db.close()
  }
})

test("invite rejects a link from outside this entry", async () => {
  const db = directory(":memory:")
  const accessCode = db.enroll("desktop")
  // The relay's base keeps the default port, so its pair link no longer matches the entry it must connect through.
  const relay = hub({ db, base: new URL("http://127.0.0.1/"), port: 0 })
  const entry = `http://127.0.0.1:${relay.port}/`

  const pairing = phoneRelay({ entry, key: () => accessCode, endpoint })

  try {
    expect(pairing.start()).toBe(true)
    await pairing.waitConnected(AbortSignal.timeout(5_000))
    await expect(pairing.invite(AbortSignal.timeout(5_000))).rejects.toThrow("Invalid invitation")
  } finally {
    pairing.disconnect()
    await relay.stop(true)
    db.close()
  }
})
