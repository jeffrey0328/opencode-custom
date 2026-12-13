import type { Page } from "@playwright/test"
import { REMOTE_SERVER } from "./app"

// Keep the other computer online. The harness serves event streams inside fetch, before page.route.
export function setRemoteNetwork(page: Page, online: boolean) {
  return page.evaluate(
    ({ server, online }) => {
      const key = "remote-network-offline"

      if (online) return sessionStorage.removeItem(key)
      sessionStorage.setItem(key, "1")
      const original = window.fetch.bind(window)

      window.fetch = (input, init) => {
        const url = new URL(input instanceof Request ? input.url : input, location.href)

        if (url.origin === server && url.pathname.startsWith("/api/") && sessionStorage.getItem(key))
          return Promise.reject(new TypeError("Failed to fetch"))

        return original(input, init)
      }
    },
    { server: REMOTE_SERVER, online },
  )
}
