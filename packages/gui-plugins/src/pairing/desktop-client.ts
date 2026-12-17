import { Option, Schema } from "effect"

const Devices = Schema.Array(
  Schema.Struct({
    id: Schema.String.check(Schema.isPattern(/^[a-f0-9-]+$/)),
    name: Schema.String,
    online: Schema.Boolean,
  }),
)

// The relay's 202 names the held pairing request and the approval window it waits out.
const Accepted = Schema.Struct({
  id: Schema.String.check(Schema.isPattern(/^[a-f0-9-]+$/)),
  expires_in: Schema.Number,
})

/** A desktop visitor uses the same relay grants as the phone hub. Its cookie stays in main. */
export function desktopClient(options: {
  entry: string
  read: () => string
  write: (value: string) => void
  name: string
}) {
  const entry = new URL(options.entry)

  if (
    !["http:", "https:"].includes(entry.protocol) ||
    entry.username ||
    entry.password ||
    entry.search ||
    entry.hash ||
    (entry.protocol === "http:" && !["localhost", "127.0.0.1", "[::1]"].includes(entry.hostname)) ||
    !["/opencode/", "/blackbean/"].includes(entry.pathname)
  )
    throw new Error("Invalid relay entry")

  const base = new URL("/opencode/hub/", entry)
  const cookieName = entry.protocol === "https:" ? "__Secure-oc_phone" : "oc_phone"
  const cookiePattern = new RegExp(`^${cookieName}=[a-zA-Z0-9_-]{43}$`)

  function cookie() {
    const value = options.read()

    if (value && !cookiePattern.test(value)) throw new Error("Invalid relay cookie")

    return value
  }

  function request(path: string, init: RequestInit, signal: AbortSignal) {
    const headers = new Headers(init.headers)
    const value = cookie()

    if (value) headers.set("cookie", value)
    headers.set("origin", entry.origin)

    return fetch(new URL(path, base), { ...init, headers, redirect: "manual", signal })
  }

  const grant = (response: Response, signal: AbortSignal) => {
    const value = response.headers.get("set-cookie")?.split(";", 1)[0]

    if (!value || !cookiePattern.test(value)) throw new Error("Invalid relay cookie")
    signal.throwIfAborted()
    options.write(value)
  }

  return {
    async pair(link: string, signal: AbortSignal) {
      const url = URL.parse(link.trim())

      if (
        !url ||
        url.origin !== entry.origin ||
        url.username ||
        url.password ||
        url.search ||
        !["/opencode/", "/blackbean/"].includes(url.pathname)
      )
        throw new Error("Invalid invitation")
      const hash = new URLSearchParams(url.hash.slice(1))
      const code = hash.get("pair")

      if (!code || !/^[a-zA-Z0-9_-]{43}$/.test(code) || [...hash.keys()].length !== 1)
        throw new Error("Invalid invitation")

      const response = await request(
        "pair",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ code, name: options.name, kind: "desktop" }),
        },
        signal,
      )

      // An older relay grants the code at once; the current one holds it until the other computer confirms.
      if (response.status === 204) return grant(response, signal)

      if (response.status !== 202) throw new Error("Pairing failed")

      const accepted = Schema.decodeUnknownOption(Accepted)(await response.json().catch(() => null))

      if (Option.isNone(accepted)) throw new Error("Pairing failed")

      // The other computer's confirmation is what hands out the credential: poll until it settles, bounded
      // by the approval window the relay named plus a grace for a slow decision.
      const deadline = Date.now() + accepted.value.expires_in * 1000 + 15_000

      while (Date.now() < deadline) {
        // A bounded pause between polls; aborting ends the wait without an error to catch.
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 1500)
          signal.addEventListener("abort", () => clearTimeout(timer), { once: true })
        })

        signal.throwIfAborted()

        const poll = await request(
          `pair/${accepted.value.id}`,
          { method: "GET" },
          AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
        )

        if (poll.status === 204) return grant(poll, signal)

        if (poll.status === 404 || poll.status === 410) throw new Error("Pairing failed")
      }

      throw new Error("Pairing failed")
    },
    async list(signal: AbortSignal) {
      const response = await request("devices", { method: "GET" }, signal)

      if (!response.ok) throw new Error("Unable to list devices")

      return Schema.decodeUnknownSync(Devices)(await response.json())
    },
    async remove(id: string, signal: AbortSignal) {
      const response = await request(`devices/${encodeURIComponent(id)}`, { method: "DELETE" }, signal)

      if (response.status === 403 && !(await this.list(signal)).some((device) => device.id === id)) return

      if (response.status !== 204) throw new Error("Unable to remove device")
    },
  }
}
