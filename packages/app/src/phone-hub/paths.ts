// The installed app ID, server keys and path-scoped phone pairing belong to the original relay.
export function relayBase(page: string) {
  return page === "/blackbean/" ? "/opencode/" : page
}

export function pairCode(value: string, page: URL) {
  const url = URL.parse(value.trim())

  if (!url || url.origin !== page.origin) return

  if (url.pathname !== page.pathname && url.pathname !== relayBase(page.pathname)) return

  return new URLSearchParams(url.hash.slice(1)).get("pair")
}

// The name this phone asks under, so the computer's confirmation can tell whose request it is.
export function deviceName(userAgent: string) {
  if (/iPad/i.test(userAgent)) return "iPad"

  if (/iPhone/i.test(userAgent)) return "iPhone"

  if (/Android/i.test(userAgent)) return "Android"

  return "Phone"
}
