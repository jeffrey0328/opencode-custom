import { expect, test } from "bun:test"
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

test("an online computer never serves the phone web bundle: the relay refuses it, and nginx serves the static copy", async () => {
  const db = directory(":memory:")
  const accessCode = db.enroll("web test")
  const relay = hub({ db, base: new URL("http://localhost/"), port: 0 })
  let served = 0
  const local = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch() {
      served++
      return new Response("<html>ok</html>", { headers: { "content-type": "text/html" } })
    },
  })
  const connection = connect({ entry: relay.url.href, accessCode, server: local.url.origin })
  try {
    await waitFor(async () => connection.online())

    const response = await fetch(new URL("/blackbean/index.html", relay.url))
    expect(response.status).toBe(403)
    expect(served).toBe(0)
  } finally {
    connection.disconnect()
    await connection.done
    await relay.stop(true)
    await local.stop(true)
    db.close()
  }
})

test("a device-scoped web path is not forwarded, while API forwarding stays sandboxed", async () => {
  const db = directory(":memory:")
  const accessCode = db.enroll("web test")
  const device = db.identify(accessCode)!
  const phone = db.redeem(db.invite(device), "")!
  const relay = hub({ db, base: new URL("http://localhost/"), port: 0 })
  const local = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const pathname = new URL(request.url).pathname
      if (pathname === "/api/info")
        return Response.json({ version: "test" }, { headers: { "content-type": "application/json" } })
      return new Response(null, { status: 404 })
    },
  })
  const connection = connect({ entry: relay.url.href, accessCode, server: local.url.origin })
  try {
    await waitFor(async () => connection.online())

    const web = await fetch(new URL(`/hub/d/${device}/blackbean/sw.js`, relay.url), {
      headers: { cookie: `oc_phone=${phone}`, origin: "http://localhost" },
    })
    expect(web.status).toBe(403)

    const api = await fetch(new URL(`/hub/d/${device}/api/info`, relay.url), {
      headers: { cookie: `oc_phone=${phone}`, origin: "http://localhost" },
    })
    expect(api.status).toBe(200)
    expect(api.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox")
    expect(api.headers.get("cache-control")).toBe("no-store")
  } finally {
    connection.disconnect()
    await connection.done
    await relay.stop(true)
    await local.stop(true)
    db.close()
  }
})
