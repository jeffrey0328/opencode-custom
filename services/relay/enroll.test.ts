import { expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { hub } from "./hub"
import { directory } from "./store"

type Limits = Partial<{
  openEnroll: boolean
  enrollPerHour: number
  maxDevicesPerIp: number
  maxForwardsPerDevice: number
  reconcileMs: number
}>

// A real sqlite file in a temp directory and a real hub, as the deploy runs them.
async function relayTest(limits: Limits, run: (relay: Bun.Server, db: ReturnType<typeof directory>) => Promise<void>) {
  const folder = await mkdtemp(join(tmpdir(), "relay-enroll-"))
  const db = directory(join(folder, "relay.sqlite"))
  const relay = hub({ db, base: new URL("http://localhost/"), port: 0, ...limits })
  try {
    await run(relay, db)
  } finally {
    await relay.stop(true)
    db.close()
    await rm(folder, { recursive: true, force: true })
  }
}

// The desktop calls enrollment without an Origin header; only the per-IP limits guard it.
const enroll = (relay: Bun.Server, name = "test-desktop") =>
  fetch(new URL("/hub/enroll", relay.url), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name }),
  })

const CODE = /^[a-zA-Z0-9_-]{43}$/

test("open self-registration is off unless a deployment turns it on", async () => {
  // An empty option set leaves openEnroll unset: the deployment default must be the closed path,
  // with no environment change needed.
  await relayTest({}, async (relay) => {
    const closed = await enroll(relay)
    expect(closed.status).toBe(403)
    expect(await closed.json()).toEqual({ error: "enroll-disabled" })
  })
})

test("a deployment that opts in returns one-time codes and keeps each device's credential apart", async () => {
  await relayTest({ openEnroll: true }, async (relay, db) => {
    const first = await enroll(relay, "living-room")
    expect(first.status).toBe(200)
    const firstCode = (await first.json()).code as string
    expect(CODE.test(firstCode)).toBe(true)

    const second = await enroll(relay, "study-laptop")
    const secondCode = (await second.json()).code as string
    expect(secondCode).not.toBe(firstCode)

    const firstID = db.identify(firstCode)
    const secondID = db.identify(secondCode)
    expect(firstID).toBeTruthy()
    expect(secondID).toBeTruthy()
    expect(firstID).not.toBe(secondID)
    // One device's code never identifies the other, and both count against their source IP.
    expect(db.identify(secondCode)).not.toBe(firstID)
    expect(db.deviceCount("127.0.0.1")).toBe(2)
    expect(db.listDevices().map((device) => device.name)).toEqual(["living-room", "study-laptop"])
  })
})

test("enrollment is rate limited per source IP with a distinguishable reason", async () => {
  await relayTest({ openEnroll: true, enrollPerHour: 2 }, async (relay) => {
    expect((await enroll(relay)).status).toBe(200)
    expect((await enroll(relay)).status).toBe(200)

    const limited = await enroll(relay)
    expect(limited.status).toBe(429)
    expect(await limited.json()).toEqual({ error: "rate-limited" })
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0)
  })
})

test("one source IP cannot enroll past its device cap", async () => {
  await relayTest({ openEnroll: true, enrollPerHour: 10, maxDevicesPerIp: 1 }, async (relay) => {
    expect((await enroll(relay)).status).toBe(200)

    const capped = await enroll(relay)
    expect(capped.status).toBe(403)
    expect(await capped.json()).toEqual({ error: "device-limit" })
  })
})

test("the open-enroll switch falls back to manual issuance", async () => {
  await relayTest({ openEnroll: false }, async (relay, db) => {
    const closed = await enroll(relay)
    expect(closed.status).toBe(403)
    expect(await closed.json()).toEqual({ error: "enroll-disabled" })

    // The governance CLI path is untouched: an admin still issues codes by hand.
    const code = db.enroll("office")
    expect(CODE.test(code)).toBe(true)
    expect(db.identify(code)).toBeTruthy()
  })
})

test("behind the relay's proxy, each visitor's own address is counted against the limits", async () => {
  await relayTest({ openEnroll: true, enrollPerHour: 1 }, async (relay) => {
    // The proxy always connects from loopback and names the visitor in X-Real-IP.
    const through = (visitor: string) =>
      fetch(new URL("/hub/enroll", relay.url), {
        method: "POST",
        headers: { "content-type": "application/json", "x-real-ip": visitor },
        body: JSON.stringify({ name: "test-desktop" }),
      })

    expect((await through("203.0.113.7")).status).toBe(200)
    expect((await through("203.0.113.8")).status).toBe(200)
    expect((await through("203.0.113.7")).status).toBe(429)
  })
})

test("revoking a device drops its live connection and its credential stops identifying", async () => {
  await relayTest({ reconcileMs: 50 }, async (relay, db) => {
    const code = db.enroll("doomed")
    const device = db.identify(code)!
    const socket = new WebSocket(`ws://127.0.0.1:${relay.port}/hub/connect`, {
      headers: { authorization: `Bearer ${code}` },
    })
    const closed = Promise.withResolvers<number>()
    socket.onclose = (event) => closed.resolve(event.code)
    await new Promise<void>((resolve, reject) => {
      socket.onopen = () => resolve()
      socket.onerror = reject
    })

    expect(db.revokeDevice(device)).toBe(true)
    // Revoking twice is not a second removal.
    expect(db.revokeDevice(device)).toBe(false)
    expect(await closed.promise).toBe(4001)
    expect(db.identify(code)).toBeUndefined()

    // A new connection with the revoked credential is refused.
    const refused = Promise.withResolvers<void>()
    const again = new WebSocket(`ws://127.0.0.1:${relay.port}/hub/connect`, {
      headers: { authorization: `Bearer ${code}` },
    })
    again.onerror = () => refused.resolve()
    await refused.promise
    again.close()
  })
})

test("one device cannot hold more forwarded requests than its quota", async () => {
  await relayTest({ maxForwardsPerDevice: 1 }, async (relay, db) => {
    const code = db.enroll("desktop")
    const device = db.identify(code)!
    const phone = db.redeem(db.invite(device), "")!
    const headers = { cookie: `oc_phone=${phone}` }
    const path = new URL(`/hub/d/${device}/api/stream`, relay.url)

    const socket = new WebSocket(`ws://127.0.0.1:${relay.port}/hub/connect`, {
      headers: { authorization: `Bearer ${code}` },
    })
    // The device answers each request with a small event stream it keeps open until told to end, so the
    // forward stays pending and counts against the quota. Bun's fetch waits for the first body chunk.
    const forwarded = Promise.withResolvers<string>()
    let current = ""
    socket.onmessage = (event) => {
      const frame = JSON.parse(event.data as string)
      if (frame.type !== "request") return
      current = frame.id
      socket.send(
        JSON.stringify({ type: "head", id: frame.id, status: 200, headers: { "content-type": "text/event-stream" } }),
      )
      socket.send(JSON.stringify({ type: "chunk", id: frame.id, data: btoa("data: open\n\n") }))
      forwarded.resolve(frame.id)
    }
    await new Promise<void>((resolve, reject) => {
      socket.onopen = () => resolve()
      socket.onerror = reject
    })

    const first = fetch(path, { headers })
    await forwarded.promise
    expect((await first).status).toBe(200)

    const over = await fetch(path, { headers })
    expect(over.status).toBe(429)
    expect(await over.json()).toEqual({ error: "forward-limit" })

    // Ending the held stream frees the quota; the finished body is the proof the slot came back.
    const firstResponse = await first
    socket.send(JSON.stringify({ type: "end", id: current }))
    const reader = firstResponse.body!.getReader()
    expect(new TextDecoder().decode((await reader.read()).value)).toBe("data: open\n\n")
    expect((await reader.read()).done).toBe(true)

    const third = await fetch(path, { headers })
    expect(third.status).toBe(200)
    await third.body?.cancel()

    socket.close()
  })
})