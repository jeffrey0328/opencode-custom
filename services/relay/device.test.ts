import { expect, jest, test } from "bun:test"
import { renderUnicodeCompact } from "../../packages/util/src/qr"
import { hub } from "./hub"
import { directory } from "./store"
import { connect } from "./device"

async function waitFor(check: () => boolean | Promise<boolean>, timeout = 10_000) {
  const deadline = performance.now() + timeout
  while (performance.now() < deadline) {
    if (await check()) return
    await Bun.sleep(20)
  }
  throw new Error("Timed out waiting for relay state")
}

test("connects through the real hub, waits for phone approval, forwards safely, and reconnects", async () => {
  const db = directory(":memory:")
  const accessCode = db.enroll("device test")
  const device = db.identify(accessCode)!
  let relay = hub({ db, base: new URL("http://localhost/"), port: 0 })
  const localRequests: Request[] = []
  let local = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      localRequests.push(request)
      if (new URL(request.url).pathname === "/api/large") return new Response(new Uint8Array(140 * 1024))
      return Response.json({
        path: new URL(request.url).pathname + new URL(request.url).search,
        body: await request.text(),
      })
    },
  })
  const logs: string[] = []
  const originalLog = console.log
  const previousUsername = process.env.OPENCODE_SERVER_USERNAME
  const previousPassword = process.env.OPENCODE_SERVER_PASSWORD
  process.env.OPENCODE_SERVER_USERNAME = "device-user"
  process.env.OPENCODE_SERVER_PASSWORD = "device-secret"
  console.log = (...values) => logs.push(values.join(" "))
  const connection = connect({
    entry: `http://localhost:${relay.port}/`,
    accessCode,
    server: `http://127.0.0.1:${local.port}`,
  })

  try {
    await waitFor(async () => relay && (await fetch(new URL("/hub/devices", relay.url))).ok)
    await waitFor(() => logs.some((line) => line.includes("已连接到入口")))

    const pairLogCount = logs.length
    connection.pair()
    await waitFor(() => logs.slice(pairLogCount).some((line) => line.includes("#pair=")))
    const pairLink = logs.slice(pairLogCount).find((line) => line.includes("#pair="))!
    const pairUrl = new URL(pairLink.slice(pairLink.indexOf("配对链接：") + "配对链接：".length))
    expect(logs.slice(pairLogCount)).toContain(renderUnicodeCompact(pairUrl.href))
    const code = new URLSearchParams(pairUrl.hash.slice(1)).get("pair")!
    const beforeApproval = await fetch(new URL(`/hub/d/${device}/api/echo`, relay.url), {
      method: "POST",
      headers: { origin: "http://localhost", "content-type": "text/plain" },
      body: "pending",
    })
    expect(beforeApproval.status).toBe(403)

    const asked = await fetch(new URL("/hub/pair", relay.url), {
      method: "POST",
      headers: { origin: "http://localhost", "content-type": "application/json" },
      body: JSON.stringify({ code }),
    })
    expect(asked.status).toBe(202)
    const requestId = (await asked.json()).id as string
    // This connection is the device: its approval settles the request and hands the phone its credential.
    expect(await connection.approvePair(requestId)).toBe("approved")
    const approved = await fetch(new URL(`/hub/pair/${requestId}`, relay.url))
    expect(approved.status).toBe(204)
    const cookie = approved.headers.get("set-cookie")!.split(";")[0]

    const forwarded = await fetch(new URL(`/hub/d/${device}/api/echo?from=phone`, relay.url), {
      method: "POST",
      headers: {
        origin: "http://localhost",
        cookie,
        authorization: "Bearer client-secret",
        "content-type": "text/plain",
      },
      body: "approved",
    })
    expect(await forwarded.json()).toEqual({ path: "/api/echo?from=phone", body: "approved" })
    expect(localRequests).toHaveLength(1)
    expect(localRequests[0].headers.get("authorization")).toBe(
      `Basic ${Buffer.from("device-user:device-secret").toString("base64")}`,
    )
    expect(localRequests[0].headers.get("cookie")).toBeNull()

    const large = await fetch(new URL(`/hub/d/${device}/api/large`, relay.url), { headers: { cookie } })
    expect(large.status).toBe(200)
    expect((await large.arrayBuffer()).byteLength).toBe(140 * 1024)

    const online = async () =>
      (await fetch(new URL("/hub/devices", relay!.url), { headers: { cookie } })).json() as Promise<
        Array<{ id: string; online: boolean }>
      >
    await waitFor(async () => (await online()).some((item) => item.id === device && item.online))

    const relayPort = Number(relay.url.port)
    await relay.stop(true)
    relay = hub({ db, base: new URL("http://localhost/"), port: relayPort })
    await waitFor(async () => (await online()).some((item) => item.id === device && item.online))
    const afterRecovery = await fetch(new URL(`/hub/d/${device}/api/echo`, relay.url), {
      method: "POST",
      headers: { origin: "http://localhost", cookie, "content-type": "text/plain" },
      body: "reconnected",
    })
    expect(await afterRecovery.json()).toEqual({ path: "/api/echo", body: "reconnected" })

    connection.disconnect()
    await connection.done
    await waitFor(async () => !(await online()).some((item) => item.id === device && item.online))
  } finally {
    connection.disconnect()
    console.log = originalLog
    if (previousUsername === undefined) delete process.env.OPENCODE_SERVER_USERNAME
    else process.env.OPENCODE_SERVER_USERNAME = previousUsername
    if (previousPassword === undefined) delete process.env.OPENCODE_SERVER_PASSWORD
    else process.env.OPENCODE_SERVER_PASSWORD = previousPassword
    await relay.stop(true)
    await local.stop(true)
    db.close()
  }
})

test("replaces an open socket that stops answering, keeping the phone paired", async () => {
  const db = directory(":memory:")
  const accessCode = db.enroll("test")
  const relay = hub({ db, base: new URL("http://localhost/"), port: 0 })
  const local = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("online") })
  const first = Promise.withResolvers<void>()
  const restored = Promise.withResolvers<void>()
  const invite = Promise.withResolvers<string>()
  const states: boolean[] = []
  jest.useFakeTimers()
  const connection = connect({
    entry: relay.url.href,
    accessCode,
    server: local.url.origin,
    onStatus(online) {
      states.push(online)
      if (online) (states.length === 1 ? first : restored).resolve()
    },
    onPair: invite.resolve,
  })
  try {
    await first.promise
    connection.pair()
    const code = new URLSearchParams(new URL(await invite.promise).hash.slice(1)).get("pair")
    const asked = await fetch(new URL("/hub/pair", relay.url), {
      method: "POST",
      headers: { origin: "http://localhost" },
      body: JSON.stringify({ code }),
    })
    expect(asked.status).toBe(202)
    const requestId = (await asked.json()).id as string
    expect(await connection.approvePair(requestId)).toBe("approved")
    const paired = await fetch(new URL(`/hub/pair/${requestId}`, relay.url))
    const cookie = paired.headers.get("set-cookie")!.split(";")[0]
    const url = new URL(`/hub/d/${db.identify(accessCode)}/api/status`, relay.url)
    const read = () => fetch(url, { headers: { cookie } }).then((response) => response.text())

    // A round trip after the ping lets the hub's pong arrive before the next tick.
    jest.advanceTimersToNextTimer()
    expect(await read()).toBe("online")
    jest.advanceTimersToNextTimer()
    expect(states).toEqual([true])
    // Advance past the next deadline without letting the socket deliver any more frames.
    jest.advanceTimersToNextTimer()
    expect(connection.online()).toBe(false)
    expect(states).toEqual([true, false])
    jest.advanceTimersToNextTimer()
    await restored.promise
    expect(await read()).toBe("online")
    expect(states).toEqual([true, false, true])
    connection.disconnect()
    jest.advanceTimersByTime(60_000)
    expect(connection.online()).toBe(false)
    expect(states).toEqual([true, false, true])
  } finally {
    connection.disconnect()
    jest.useRealTimers()
    await relay.stop(true)
    await local.stop(true)
    db.close()
  }
})

test("preserves the entry path prefix and reconnects after a dropped socket", async () => {
  const observed: string[] = []
  let accepted = 0
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request, instance) {
      observed.push(new URL(request.url).pathname)
      if (request.headers.get("authorization") !== "Bearer only-this-device") return new Response(null, { status: 403 })
      if (!instance.upgrade(request)) return new Response(null, { status: 400 })
      return
    },
    websocket: {
      message() {},
      open(socket) {
        accepted++
        if (accepted === 1) socket.close(1012, "temporary interruption")
        else socket.close(1000, "test complete")
      },
    },
  })
  const connection = connect({
    entry: `http://127.0.0.1:${server.port}/phone/`,
    accessCode: "only-this-device",
    server: "http://127.0.0.1:1",
  })
  try {
    await waitFor(() => accepted >= 2)
    expect(observed[0]).toBe("/phone/hub/connect")
    expect(observed.every((pathname) => pathname === "/phone/hub/connect")).toBe(true)
  } finally {
    connection.disconnect()
    await connection.done
    await server.stop(true)
  }
})

// A revoked device key is turned away for good: the connection ends instead of retrying the dead credential.
test("ends the connection without retrying when the hub rejects the credential", async () => {
  let attempts = 0
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request, instance) {
      attempts++
      if (request.headers.get("authorization") !== "Bearer good") return new Response(null, { status: 403 })
      if (!instance.upgrade(request)) return new Response(null, { status: 400 })
      return
    },
    websocket: { message() {}, open() {} },
  })
  const rejected = Promise.withResolvers<void>()
  const connection = connect({
    entry: `http://127.0.0.1:${server.port}/`,
    accessCode: "revoked",
    server: "http://127.0.0.1:1",
    onAuthFailed: () => rejected.resolve(),
  })
  try {
    await rejected.promise
    expect(connection.online()).toBe(false)
    await connection.done
    // The first retry backoff is 500 ms; a retrying connection would have asked again by now.
    await Bun.sleep(700)
    expect(attempts).toBe(1)
  } finally {
    connection.disconnect()
    await server.stop(true)
  }
})

test("ends the connection when the hub drops an online device as revoked", async () => {
  let attempts = 0
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request, instance) {
      attempts++
      if (request.headers.get("authorization") !== "Bearer good") return new Response(null, { status: 403 })
      if (!instance.upgrade(request)) return new Response(null, { status: 400 })
      return
    },
    websocket: { message() {}, open(socket) { socket.close(4001, "Device revoked") } },
  })
  const rejected = Promise.withResolvers<void>()
  const connection = connect({
    entry: `http://127.0.0.1:${server.port}/`,
    accessCode: "good",
    server: "http://127.0.0.1:1",
    onAuthFailed: () => rejected.resolve(),
  })
  try {
    await rejected.promise
    expect(connection.online()).toBe(false)
    await connection.done
    await Bun.sleep(700)
    expect(attempts).toBe(1)
  } finally {
    connection.disconnect()
    await server.stop(true)
  }
})
