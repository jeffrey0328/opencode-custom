import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { afterAll, beforeAll, expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { hub } from "../../../../services/relay/hub"
import { directory } from "../../../../services/relay/store"
import { enrollDevice, ensureDeviceKey } from "./enroll"

// The enroll client runs in Electron's main process: use the runtime's own fetch and Response, not happy-dom's.
beforeAll(() => GlobalRegistrator.unregister())

afterAll(() => GlobalRegistrator.register())

const CODE = /^[a-zA-Z0-9_-]{43}$/

type Limits = Partial<
  Pick<
    Parameters<typeof hub>[0],
    "openEnroll" | "enrollPerHour" | "maxDevicesPerIp" | "maxForwardsPerDevice" | "reconcileMs"
  >
>

// The real relay hub over a real sqlite file, as the desktop meets it in production.
async function enrollTest(
  limits: Limits,
  run: (entry: string, db: ReturnType<typeof directory>) => Promise<void>,
) {
  const folder = await mkdtemp(join(tmpdir(), "pairing-enroll-"))
  const db = directory(join(folder, "relay.sqlite"))
  const relay = hub({ db, base: new URL("http://localhost/"), port: 0, openEnroll: true, ...limits })

  try {
    await run(`http://127.0.0.1:${relay.port}/`, db)
  } finally {
    await relay.stop(true)
    db.close()
    await rm(folder, { recursive: true, force: true })
  }
}

test("registration returns a one-time code that identifies its own device only", async () => {
  await enrollTest({}, async (entry, db) => {
    const first = await enrollDevice(entry, "living-room")

    if (!first.ok) throw new Error(`enrollment failed: ${first.reason}`)
    expect(CODE.test(first.code)).toBe(true)
    const firstID = db.identify(first.code)
    expect(firstID).toBeTruthy()

    const second = await enrollDevice(entry, "study-laptop")

    if (!second.ok) throw new Error(`enrollment failed: ${second.reason}`)
    expect(second.code).not.toBe(first.code)
    const secondID = db.identify(second.code)
    expect(secondID).toBeTruthy()
    expect(firstID).not.toBe(secondID)
    expect(db.identify(first.code)).toBe(firstID)
    expect(db.identify(second.code)).toBe(secondID)
  })
})

test("a throttled registration reports the rate limit", async () => {
  await enrollTest({ enrollPerHour: 2 }, async (entry) => {
    const first = await enrollDevice(entry, "desktop")

    if (!first.ok) throw new Error(`enrollment failed: ${first.reason}`)

    const second = await enrollDevice(entry, "desktop")

    if (!second.ok) throw new Error(`enrollment failed: ${second.reason}`)
    expect(await enrollDevice(entry, "desktop")).toEqual({ ok: false, reason: "rate-limited" })
  })
})

test("a network past its device cap is told the relay's computer limit has been reached", async () => {
  await enrollTest({ enrollPerHour: 10, maxDevicesPerIp: 1 }, async (entry) => {
    const first = await enrollDevice(entry, "desktop")

    if (!first.ok) throw new Error(`enrollment failed: ${first.reason}`)
    expect(await enrollDevice(entry, "second")).toEqual({ ok: false, reason: "device-limit" })
  })
})

test("a relay with open enrollment turned off falls back to manual issuance", async () => {
  await enrollTest({ openEnroll: false }, async (entry, db) => {
    expect(await enrollDevice(entry, "desktop")).toEqual({ ok: false, reason: "enroll-disabled" })
    // The governance path still issues codes by hand.
    expect(CODE.test(db.enroll("office"))).toBe(true)
  })
})

test("an unreachable relay reports the network", async () => {
  expect(await enrollDevice("http://127.0.0.1:1/", "desktop")).toEqual({ ok: false, reason: "network" })
})

test("a relay without the enrollment endpoint answers as unavailable", async () => {
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => Response.json({ error: "没有访问权限" }, { status: 403 }),
  })

  try {
    expect(await enrollDevice(`http://127.0.0.1:${server.port}/`, "desktop")).toEqual({
      ok: false,
      reason: "relay-unavailable",
    })
  } finally {
    await server.stop(true)
  }
})

test("a computer without a device key registers one and saves it", async () => {
  await enrollTest({}, async (entry, db) => {
    const saved: string[] = []
    const failed = await ensureDeviceKey({ entry, name: "desktop", stored: () => undefined, save: (code) => saved.push(code) })

    expect(failed).toBeUndefined()
    expect(saved).toHaveLength(1)
    expect(db.identify(saved[0])).toBeTruthy()
  })
})

test("a computer with a stored device key keeps it and registers nothing new", async () => {
  await enrollTest({}, async (entry, db) => {
    const kept = db.enroll("kept")
    const saved: string[] = []
    const failed = await ensureDeviceKey({ entry, name: "desktop", stored: () => kept, save: (code) => saved.push(code) })

    expect(failed).toBeUndefined()
    expect(saved).toEqual([])
    expect(db.listDevices().map((device) => device.name)).toEqual(["kept"])
  })
})

test("a refused registration reports its reason and saves no key", async () => {
  await enrollTest({ openEnroll: false }, async (entry) => {
    const saved: string[] = []
    const failed = await ensureDeviceKey({ entry, name: "desktop", stored: () => undefined, save: (code) => saved.push(code) })

    expect(failed).toBe("enroll-disabled")
    expect(saved).toEqual([])
  })
})
