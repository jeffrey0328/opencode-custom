import { expect, test } from "bun:test"
import { hub } from "./hub"
import { directory } from "./store"

test("pairing is single use and revocation applies only to one phone and one device", async () => {
  const db = directory(":memory:")
  const base = new URL("https://example.org/phone/")
  await using server = hub({ db, base, port: 0 })
  const first = db.identify(db.enroll("desktop"))!
  const second = db.identify(db.enroll("laptop"))!
  function request(path: string, cookie = "", method = "GET", code?: string) {
    return fetch(new URL(`/hub/${path}`, server.url), {
      headers: { origin: base.origin, cookie },
      method,
      body: code && JSON.stringify({ code }),
    })
  }
  async function pair(code: string, cookie = "") {
    const response = await request("pair", cookie, "POST", code)
    expect(response.status).toBe(204)
    return response.headers.get("set-cookie")!.split(";")[0]
  }
  const code = db.invite(first)
  const a = await pair(code)
  expect((await request("pair", "", "POST", code)).status).toBe(403)
  const b = await pair(db.invite(first))
  expect(b).not.toBe(a)
  expect((await request(`d/${second}/api/info`, b)).status).toBe(403)
  expect(await pair(db.invite(second), a)).toBe(a)
  expect((await request(`devices/${first}`, a, "DELETE")).status).toBe(204)
  expect((await request(`d/${first}/api/info`, a)).status).toBe(403)
  expect((await request(`d/${first}/api/info`, b)).status).toBe(503)
  expect(await (await request("devices", a)).json()).toEqual([{ id: second, name: "laptop", online: false }])
  expect(await (await request("devices")).json()).toEqual([])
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
