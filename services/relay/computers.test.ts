import { expect, test } from "bun:test"
import { connect } from "./device"
import { hub } from "./hub"
import { directory } from "./store"
import { computerConnections } from "../../packages/gui-plugins/src/pairing/computers"

test("two computers use the relay, reopen with the same grant and remove only their own access", async () => {
  const db = directory(":memory:")
  const key = db.enroll("Office")
  const id = db.identify(key)!
  const phone = db.redeem(db.invite(id), "")!
  const online = Promise.withResolvers<void>()
  const local = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: async (request) =>
      Response.json({
        path: new URL(request.url).pathname,
        body: await request.text(),
        cookie: request.headers.get("cookie"),
      }),
  })
  const proxy = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const url = new URL(request.url)

      return fetch(new URL(url.pathname.replace(/^\/opencode/, "") + url.search, relay.url), request)
    },
  })
  const entry = new URL("/opencode/", proxy.url)
  const relay = hub({ db, base: entry, port: 0 })
  // The owner computer confirms each joining request, as its user would.
  let owner: ReturnType<typeof connect>
  owner = connect({
    entry: relay.url.href,
    accessCode: key,
    server: local.url.origin,
    onStatus: (active) => {
      if (active) online.resolve()
    },
    onPairRequest: (request) => void owner.approvePair(request.id).catch(() => undefined),
  })
  const saved: { grant: string; devices: readonly { id: string; name: string }[] } = { grant: "", devices: [] }

  const open = (signal: AbortSignal) =>
    computerConnections({
      entry: entry.href,
      name: "Laptop",
      signal,
      read: () => saved.grant,
      write: (value) => (saved.grant = value),
      devices: () => saved.devices,
      save: (devices) => (saved.devices = devices),
      changed: () => {},
    })

  const first = new AbortController()
  const second = new AbortController()

  try {
    await online.promise
    const client = open(first.signal)
    const link = new URL(`/blackbean/#pair=${db.invite(id)}`, entry)
    await expect(client.join(`https://invalid.example/${link.hash}`, first.signal)).rejects.toThrow()
    await client.join(link.href, first.signal)
    await expect(client.join(link.href, first.signal)).rejects.toThrow()
    expect(client.state().devices).toEqual([{ id, name: "Office" }])
    expect(JSON.stringify(client.state())).not.toContain(saved.grant)
    first.abort()
    const reopened = open(second.signal)
    await reopened.refresh(second.signal)
    const endpoint = reopened.state().endpoint!
    const url = `${endpoint.url}/${id}/api/session`
    const authorization = `Basic ${Buffer.from(`opencode:${endpoint.password}`).toString("base64")}`
    expect((await fetch(url)).status).toBe(401)
    const response = await fetch(url, {
      method: "POST",
      headers: { authorization, origin: "oc://renderer", "content-type": "application/json" },
      body: "{}",
    })
    expect(await response.json()).toEqual({ path: "/api/session", body: "{}", cookie: null })
    await reopened.remove(id, second.signal)
    expect(reopened.state().devices).toEqual([])
    expect((await fetch(url, { headers: { authorization } })).status).toBe(403)
    expect(await owner.visitors()).toEqual([{ id: db.visitorID(phone) }])
  } finally {
    first.abort()
    second.abort()
    owner.disconnect()
    await proxy.stop(true)
    await relay.stop(true)
    await local.stop(true)
    db.close()
  }
})
