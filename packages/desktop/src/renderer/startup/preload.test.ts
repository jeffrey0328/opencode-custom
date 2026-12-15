import { describe, expect, test } from "bun:test"
import {
  createStartupState,
  selectInterfaceMounted,
  selectStartupFailure,
  transitionStartup,
} from "./machine"
import { preloadRouteResult } from "./preload"

const booting = () =>
  createStartupState({
    initialUrl: "/",
    route: { type: "home" },
    firstLaunch: false,
    preview: false,
    reducedMotion: false,
  }).state

describe("route preload", () => {
  test("reports a preload that resolved as preloaded", async () => {
    expect(await preloadRouteResult(Promise.resolve("chunk"))).toEqual({ type: "route.preloaded" })
  })

  test("a preload that rejects fails startup visibly instead of being swallowed", async () => {
    const error = new Error("chunk failed")
    const event = await preloadRouteResult(Promise.reject(error))

    expect(event).toEqual({ type: "startup.failed", error })

    const next = transitionStartup(booting(), event)

    expect(selectStartupFailure(next.state)).toEqual({ error })
    expect(selectInterfaceMounted(next.state)).toBe(false)
  })
})
