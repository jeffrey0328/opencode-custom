import type { StartupEvent } from "./machine"

/**
 * The startup event a route preload reports. A route that fails to preload is a startup failure: the same route
 * renders after the splash and would fail again, so the window must show the recovery prompt instead of the splash.
 * The rejection reason is whatever the chunk loader threw, so it is normalized here at the boundary.
 */
export function preloadRouteResult(preload: Promise<unknown>): Promise<StartupEvent> {
  return preload.then(
    () => ({ type: "route.preloaded" }),
    (reason) => ({ type: "startup.failed", error: reason instanceof Error ? reason : new Error(String(reason)) }),
  )
}
