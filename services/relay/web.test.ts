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

test("forwards the phone web bundle from an online device, preserving cache-control and its CSP", async () => {
  const db = directory(":memory:")
  const accessCode = db.enroll("web test")
  const relay = hub({ db, base: new URL("http://localhost/"), port: 0 })
  const local = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      if (new URL(request.url).pathname === "/blackbean/index.html")
        return new Response("<html>ok</html>", {
          headers: {
            "content-type": "text/html",
            "cache-control": "no-cache",
            "content-security-policy": "default-src 'self'",
          },
        })
      return new Response(null, { status: 404 })
    },
  })
  const connection = connect({ entry: relay.url.href, accessCode, server: local.url.origin })
  try {
    await waitFor(async () => connection.online())

    const response = await fetch(new URL("/blackbean/index.html", relay.url))
    expect(response.status).toBe(200)
    expect(response.headers.get("content-type")).toBe("text/html")
    expect(response.headers.get("cache-control")).toBe("no-cache")
    // The SPA must run scripts, so the relay must not sandbox the forwarded web response.
    expect(response.headers.get("content-security-policy")).toBe("default-src 'self'")
    expect(await response.text()).toBe("<html>ok</html>")
  } finally {
    connection.disconnect()
    await connection.done
    await relay.stop(true)
    await local.stop(true)
    db.close()
  }
})

test("reports 503 so nginx can fall back when no device is online", async () => {
  const db = directory(":memory:")
  const relay = hub({ db, base: new URL("http://localhost/"), port: 0 })
  try {
    const response = await fetch(new URL("/blackbean/index.html", relay.url))
    expect(response.status).toBe(503)
  } finally {
    await relay.stop(true)
    db.close()
  }
})

test("forwards a device-scoped web path while API forwarding stays sandboxed", async () => {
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
      if (pathname === "/blackbean/sw.js")
        return new Response("self.addEventListener('install', () => {})", {
          headers: { "content-type": "application/javascript", "cache-control": "no-cache" },
        })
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
    expect(web.status).toBe(200)
    expect(web.headers.get("cache-control")).toBe("no-cache")
    expect(web.headers.get("content-security-policy")).toBeNull()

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
