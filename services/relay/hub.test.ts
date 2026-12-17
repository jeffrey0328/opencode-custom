import { expect, test } from "bun:test"
import { Database } from "bun:sqlite"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { hub } from "./hub"
import { directory } from "./store"

// Polls one pairing request until it leaves "pending", bounded by a deadline.
async function settled(id: string, server: Bun.Server) {
  const deadline = performance.now() + 5_000
  while (performance.now() < deadline) {
    const response = await fetch(new URL(`/hub/pair/${id}`, server.url))
    if (response.status !== 200) return response
    await Bun.sleep(20)
  }
  throw new Error("Pairing request never settled")
}

test("pairing waits for the device's approval, is single use, and revokes per phone and device", async () => {
  const db = directory(":memory:")
  const base = new URL("https://example.org/phone/")
  await using server = hub({ db, base, port: 0 })
  const firstKey = db.enroll("desktop")
  const secondKey = db.enroll("laptop")
  const first = db.identify(firstKey)!
  const second = db.identify(secondKey)!
  // A redemption needs a computer that can confirm it, so each device holds a live socket while it pairs.
  const connect = async (key: string) => {
    const socket = new WebSocket(`ws://127.0.0.1:${server.port}/hub/connect`, {
      headers: { authorization: `Bearer ${key}` },
    })
    await new Promise<void>((resolve, reject) => {
      socket.onopen = () => resolve()
      socket.onerror = reject
    })
    return socket
  }
  const desktop = await connect(firstKey)
  const laptop = await connect(secondKey)

  function request(path: string, cookie = "", method = "GET", code?: string) {
    return fetch(new URL(`/hub/${path}`, server.url), {
      headers: { origin: base.origin, cookie },
      method,
      body: code && JSON.stringify({ code }),
    })
  }
  async function ask(code: string, cookie = "") {
    const response = await request("pair", cookie, "POST", code)
    expect(response.status).toBe(202)
    return (await response.json()).id as string
  }
  // The owning device answers the request; only its own socket may settle it.
  async function approve(id: string, socket: WebSocket) {
    socket.send(JSON.stringify({ type: "pair-approve", id }))
    const response = await settled(id, server)
    expect(response.status).toBe(204)
    return response.headers.get("set-cookie")!.split(";")[0]
  }

  const code = db.invite(first)
  const pending = await ask(code)
  // The request waits for the device: the poll reports it pending until then.
  expect((await fetch(new URL(`/hub/pair/${pending}`, server.url))).status).toBe(200)
  const a = await approve(pending, desktop)
  // Approval consumes the code: a second redemption of it fails.
  expect((await request("pair", "", "POST", code)).status).toBe(403)
  const b = await approve(await ask(db.invite(first)), desktop)
  expect(b).not.toBe(a)
  expect((await request(`d/${second}/api/info`, b)).status).toBe(403)
  expect(await approve(await ask(db.invite(second), a), laptop)).toBe(a)
  // With the devices back offline, the grants decide access exactly as before.
  desktop.close()
  laptop.close()
  expect((await request(`devices/${first}`, a, "DELETE")).status).toBe(204)
  expect((await request(`d/${first}/api/info`, a)).status).toBe(403)
  expect((await request(`d/${first}/api/info`, b)).status).toBe(503)
  expect(await (await request("devices", a)).json()).toEqual([{ id: second, name: "laptop", online: false }])
  expect(await (await request("devices")).json()).toEqual([])
  db.close()
})

test("a refused pairing request fails the phone, and the same code can ask again", async () => {
  const db = directory(":memory:")
  await using server = hub({ db, base: new URL("https://example.org/phone/"), port: 0 })
  const key = db.enroll("desktop")
  const device = db.identify(key)!
  const socket = new WebSocket(`ws://127.0.0.1:${server.port}/hub/connect`, {
    headers: { authorization: `Bearer ${key}` },
  })
  await new Promise<void>((resolve, reject) => {
    socket.onopen = () => resolve()
    socket.onerror = reject
  })
  const ask = (code: string) =>
    fetch(new URL("/hub/pair", server.url), {
      method: "POST",
      headers: { origin: "https://example.org", "content-type": "application/json" },
      body: JSON.stringify({ code }),
    })

  const code = db.invite(device)
  const refused = await ask(code)
  expect(refused.status).toBe(202)
  const id = (await refused.json()).id as string
  socket.send(JSON.stringify({ type: "pair-reject", id }))
  const outcome = await settled(id, server)
  expect(outcome.status).toBe(410)
  expect(await outcome.json()).toEqual({ error: "rejected" })
  // Nothing was granted, and the code is still inside its own lifetime: a retry asks again.
  expect(db.allowed("", device)).toBe(false)
  const retry = await ask(code)
  expect(retry.status).toBe(202)
  expect((await retry.json()).id).not.toBe(id)
  socket.close()
  db.close()
})

test("a pairing request expires with its approval window, and an expired invitation cannot pair", async () => {
  const db = directory(":memory:")
  await using server = hub({ db, base: new URL("https://example.org/phone/"), port: 0, pairApprovalMs: 50 })
  const key = db.enroll("desktop")
  const device = db.identify(key)!
  const socket = new WebSocket(`ws://127.0.0.1:${server.port}/hub/connect`, {
    headers: { authorization: `Bearer ${key}` },
  })
  await new Promise<void>((resolve, reject) => {
    socket.onopen = () => resolve()
    socket.onerror = reject
  })
  const ended = Promise.withResolvers<string>()
  socket.onmessage = (event) => {
    const frame = JSON.parse(event.data as string)
    if (frame.type === "pair-ended") ended.resolve(frame.outcome)
  }

  const accepted = await fetch(new URL("/hub/pair", server.url), {
    method: "POST",
    headers: { origin: "https://example.org", "content-type": "application/json" },
    body: JSON.stringify({ code: db.invite(device) }),
  })
  expect(accepted.status).toBe(202)
  const id = (await accepted.json()).id as string
  // The window ends the request on its own, and the device hears it too.
  expect((await settled(id, server)).status).toBe(410)
  expect(await ended.promise).toBe("expired")
  // A late approval of the expired request pairs nothing: the poll still reads the expiry.
  socket.send(JSON.stringify({ type: "pair-approve", id }))
  expect((await fetch(new URL(`/hub/pair/${id}`, server.url))).status).toBe(410)

  // A code that is not a valid invitation never becomes a request.
  const gone = await fetch(new URL("/hub/pair", server.url), {
    method: "POST",
    headers: { origin: "https://example.org", "content-type": "application/json" },
    body: JSON.stringify({ code: "not-an-invitation" }),
  })
  expect(gone.status).toBe(403)
  socket.close()
  db.close()
})

test("an invitation past its own lifetime cannot pair, even while a held request waits on approval", async () => {
  const folder = await mkdtemp(join(tmpdir(), "relay-pair-"))
  const file = join(folder, "relay.sqlite")
  const db = directory(file)
  await using server = hub({ db, base: new URL("https://example.org/phone/"), port: 0 })
  const key = db.enroll("desktop")
  const device = db.identify(key)!
  const socket = new WebSocket(`ws://127.0.0.1:${server.port}/hub/connect`, {
    headers: { authorization: `Bearer ${key}` },
  })
  await new Promise<void>((resolve, reject) => {
    socket.onopen = () => resolve()
    socket.onerror = reject
  })
  const ask = (code: string) =>
    fetch(new URL("/hub/pair", server.url), {
      method: "POST",
      headers: { origin: "https://example.org", "content-type": "application/json" },
      body: JSON.stringify({ code }),
    })

  // The invitation's own 120 s lifetime runs out while its request waits; approval then finds nothing to consume.
  const code = db.invite(device)
  const held = await ask(code)
  expect(held.status).toBe(202)
  const id = (await held.json()).id as string
  const raw = new Database(file)
  raw.run("UPDATE invitations SET expires=0")
  raw.close()
  socket.send(JSON.stringify({ type: "pair-approve", id }))
  const outcome = await settled(id, server)
  expect(outcome.status).toBe(410)
  expect(await outcome.json()).toEqual({ error: "expired" })

  // An expired invitation is refused at the door.
  expect((await ask(code)).status).toBe(403)
  socket.close()
  db.close()
  await rm(folder, { recursive: true, force: true })
})

test("a pairing request from an offline device is refused, and a retry once online asks again", async () => {
  const db = directory(":memory:")
  await using server = hub({ db, base: new URL("https://example.org/phone/"), port: 0 })
  const key = db.enroll("desktop")
  const device = db.identify(key)!
  const code = db.invite(device)
  const offline = await fetch(new URL("/hub/pair", server.url), {
    method: "POST",
    headers: { origin: "https://example.org", "content-type": "application/json" },
    body: JSON.stringify({ code }),
  })
  expect(offline.status).toBe(503)
  expect(await offline.json()).toEqual({ error: "device-offline" })

  const socket = new WebSocket(`ws://127.0.0.1:${server.port}/hub/connect`, {
    headers: { authorization: `Bearer ${key}` },
  })
  await new Promise<void>((resolve, reject) => {
    socket.onopen = () => resolve()
    socket.onerror = reject
  })
  const online = await fetch(new URL("/hub/pair", server.url), {
    method: "POST",
    headers: { origin: "https://example.org", "content-type": "application/json" },
    body: JSON.stringify({ code }),
  })
  expect(online.status).toBe(202)
  // The device going away ends the request it can no longer answer.
  socket.close()
  const id = (await online.json()).id as string
  expect((await settled(id, server)).status).toBe(410)
  db.close()
})

test("a paired phone receives events before the stream ends and revocation cancels it", async () => {
  const db = directory(":memory:")
  const base = new URL("http://localhost/")
  await using server = hub({ db, base, port: 0 })
  const key = db.enroll("office")
  const device = db.identify(key)!
  const phone = db.redeem(db.invite(device), "")!
  const headers = { cookie: `oc_phone=${phone}`, origin: base.origin }
  const socket = new WebSocket(`ws://127.0.0.1:${server.port}/hub/connect`, {
    headers: { authorization: `Bearer ${key}` },
  })
  const cancel = Promise.withResolvers<string>()
  socket.onmessage = (event) => {
    const frame = JSON.parse(event.data)
    if (frame.type === "cancel") return cancel.resolve(frame.id)
    expect(frame.path).toBe("/api/event?scope=one")
    expect(frame.headers.cookie).toBeUndefined()
    socket.send(
      JSON.stringify({ type: "head", id: frame.id, status: 200, headers: { "content-type": "text/event-stream" } }),
    )
    socket.send(JSON.stringify({ type: "chunk", id: frame.id, data: btoa("data: hello\n\n") }))
  }
  await new Promise<void>((resolve, reject) => {
    socket.onopen = () => resolve()
    socket.onerror = reject
  })
  const response = await fetch(new URL(`/hub/d/${device}/api/event?scope=one`, server.url), { headers })
  expect(response.status).toBe(200)
  expect(new TextDecoder().decode((await response.body!.getReader().read()).value)).toBe("data: hello\n\n")
  await fetch(new URL(`/hub/devices/${device}`, server.url), { method: "DELETE", headers })
  expect(await cancel.promise).toBeTruthy()
  socket.close()
  db.close()
})