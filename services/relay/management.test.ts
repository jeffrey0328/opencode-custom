import { expect, test } from "bun:test"
import { connect } from "./device"
import { hub } from "./hub"
import { directory } from "./store"

test("owner manages legacy grants without affecting other visitors or devices", async () => {
  const db = directory(":memory:")
  const key = db.enroll("owner")
  const owner = db.identify(key)!
  const other = db.identify(db.enroll("other"))!
  const first = db.redeem(db.invite(owner), "")!
  const second = db.redeem(db.invite(owner), "")!
  db.redeem(db.invite(other), first)
  const relay = hub({ db, base: new URL("http://localhost/"), port: 0 })
  const ready = Promise.withResolvers<void>()
  const streams: ReadableStreamDefaultController<Uint8Array>[] = []
  const local = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () =>
      new Response(
        new ReadableStream({
          start(controller) {
            streams.push(controller)
            controller.enqueue(new TextEncoder().encode("open"))
          },
        }),
      ),
  })
  const connection = connect({
    entry: relay.url.href,
    accessCode: key,
    server: local.url.origin,
    onStatus: (online) => {
      if (online) ready.resolve()
    },
  })
  try {
    await ready.promise
    const asked = await fetch(new URL("/hub/pair", relay.url), {
      method: "POST",
      headers: { origin: "http://localhost", "content-type": "application/json" },
      body: JSON.stringify({ code: db.invite(owner), name: "工作电脑", kind: "desktop" }),
    })
    expect(asked.status).toBe(202)
    const requestId = (await asked.json()).id as string
    // The owner's computer confirms the request; its approval is what hands the joining device its credential.
    expect(await connection.approvePair(requestId)).toBe("approved")
    const paired = await fetch(new URL(`/hub/pair/${requestId}`, relay.url))
    expect(paired.status).toBe(204)
    const desktop = paired.headers.get("set-cookie")!.split(";")[0].split("=")[1]
    const visitors = await connection.visitors()
    expect(visitors).toEqual([
      { id: db.visitorID(first) },
      { id: db.visitorID(second) },
      { id: db.visitorID(desktop), name: "工作电脑", kind: "desktop" },
    ])
    const path = new URL(`/hub/d/${owner}/api/event`, relay.url)
    const request = (phone: string) => fetch(path, { headers: { cookie: `oc_phone=${phone}` } })
    const a = await request(first)
    const b = await request(second)
    const readerA = a.body!.getReader()
    const readerB = b.body!.getReader()
    expect(new TextDecoder().decode((await readerA.read()).value)).toBe("open")
    expect(new TextDecoder().decode((await readerB.read()).value)).toBe("open")
    expect(await connection.revokeVisitor(db.visitorID(first))).toBe(true)
    expect((await readerA.read()).done).toBe(true)
    expect((await request(first)).status).toBe(403)
    expect(db.allowed(first, other)).toBe(true)
    expect(db.allowed(second, owner)).toBe(true)
    streams[1].enqueue(new TextEncoder().encode("still open"))
    expect(new TextDecoder().decode((await readerB.read()).value)).toBe("still open")
    expect(await connection.visitors()).toEqual([
      { id: db.visitorID(second) },
      { id: db.visitorID(desktop), name: "工作电脑", kind: "desktop" },
    ])
    const desktopResponse = await request(desktop)
    expect(desktopResponse.status).toBe(200)
    await desktopResponse.body?.cancel()
    expect(await connection.revokeVisitor(db.visitorID(first))).toBe(false)
    await readerB.cancel()
  } finally {
    connection.disconnect()
    await relay.stop(true)
    await local.stop(true)
    db.close()
  }
})
