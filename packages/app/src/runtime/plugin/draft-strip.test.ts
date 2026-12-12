import { expect, test } from "bun:test"
import {
  closeDraftTab,
  createDraftLayout,
  createDraftStripState,
  draftStripCarry,
  draftTabState,
  openDraftTab,
  toggleDraftRegion,
  type DraftStripPanels,
} from "./draft-strip"

const BROWSER = "file:open"

const REVIEW = "review:changes"

const README = "file:README.md"

const panels: DraftStripPanels = { transient: () => new Set([BROWSER]), defaults: () => [BROWSER, REVIEW] }

/** The strip of a draft whose region was just opened: every panel's tab, the first selected. */
const opened = () => toggleDraftRegion(createDraftStripState(), panels)

test("a new strip is closed and empty, and opening it lists every panel's tab", () => {
  const state = createDraftStripState()

  expect(state.opened).toBe(false)
  expect(draftTabState(state, BROWSER)).toBe("closed")

  const open = toggleDraftRegion(state, panels)

  expect(open.opened).toBe(true)
  expect(open.tabs.tabs.all).toEqual([BROWSER, REVIEW])
  expect(open.tabs.tabs.active).toBe(BROWSER)
  expect(draftTabState(open, BROWSER)).toBe("visible")
  expect(draftTabState(open, REVIEW)).toBe("open")
})

test("an opened file takes the browser's place, and closing it brings the browser back", () => {
  const withFile = openDraftTab(opened(), README, { tab: "preview" }, panels)

  expect(withFile.tabs.tabs.all).toEqual([README, REVIEW])
  expect(draftTabState(withFile, BROWSER)).toBe("closed")
  expect(draftTabState(withFile, README)).toBe("visible")

  const closed = closeDraftTab(withFile, README, panels)

  expect(closed.tabs.tabs.all).toEqual([REVIEW, BROWSER])
  expect(closed.dismissed).toEqual([])
})

test("opening a tab shows a closed region, and an appended tab is not selected", () => {
  const state = createDraftStripState()

  const selected = openDraftTab(state, REVIEW, undefined, panels)

  expect(selected.opened).toBe(true)
  expect(selected.tabs.tabs.active).toBe(REVIEW)

  const appended = openDraftTab(selected, BROWSER, { tab: "append" }, panels)

  expect(appended.tabs.tabs.all).toEqual([REVIEW, BROWSER])
  expect(appended.tabs.tabs.active).toBe(REVIEW)
})

test("closing a tab the strip starts with keeps it closed", () => {
  const closed = closeDraftTab(opened(), REVIEW, panels)

  expect(closed.tabs.tabs.all).toEqual([BROWSER])
  expect(closed.dismissed).toEqual([REVIEW])

  // A file that replaces the browser and closes again does not bring a dismissed tab back.
  const again = closeDraftTab(openDraftTab(closed, README, { tab: "preview" }, panels), README, panels)

  expect(again.tabs.tabs.all).toEqual([BROWSER])
})

test("closing the last tab closes the region, which opens again with every tab", () => {
  const emptied = closeDraftTab(closeDraftTab(opened(), REVIEW, panels), BROWSER, panels)

  expect(emptied.opened).toBe(false)
  expect(emptied.tabs.tabs.all).toEqual([])
  expect(emptied.dismissed).toEqual([])

  const reopened = toggleDraftRegion(emptied, panels)

  expect(reopened.opened).toBe(true)
  expect(reopened.tabs.tabs.all).toEqual([BROWSER, REVIEW])
})

test("a closed region keeps its tabs, which Layout reports as active rather than visible", () => {
  const closed = toggleDraftRegion(opened(), panels)

  expect(closed.opened).toBe(false)
  expect(closed.tabs.tabs.all).toEqual([BROWSER, REVIEW])
  expect(draftTabState(closed, BROWSER)).toBe("active")
})

test("promotion carries user-opened tabs, placement, selection, preview and scroll without sharing draft state", () => {
  const state = openDraftTab(createDraftStripState(), README, { tab: "preview" }, panels)

  const carry = draftStripCarry({
    ...state,
    tabs: {
      ...state.tabs,
      tabs: {
        ...state.tabs.tabs,
        panes: { [README]: "bottom" },
        selected: { bottom: README },
      },
    },
    scroll: { [README]: { x: 2, y: 80 } },
  })

  expect(carry.opened).toBe(true)
  expect(carry.tabs.tabs).toEqual({
    all: [README],
    active: README,
    panes: { [README]: "bottom" },
    selected: { bottom: README },
  })
  expect(carry.tabs.preview).toBe(README)
  expect(carry.scroll).toEqual({ [README]: { x: 2, y: 80 } })
  expect(carry.tabs).not.toBe(state.tabs)
  expect(carry.tabs.tabs).not.toBe(state.tabs.tabs)
  expect(carry.scroll).not.toBe(state.scroll)
})

test("the layout a plugin acts on changes the strip, and keeps its scroll offsets", () => {
  const machine = { state: opened() }

  const layout = createDraftLayout({
    key: "server\ndraft:d_1",
    state: () => machine.state,
    set: (next) => void (machine.state = next),
    panels,
  })

  layout.open(README, { tab: "preview" })

  expect(layout.stored("file")).toEqual(["README.md"])
  expect(layout.state(README)).toBe("visible")
  expect(layout.state(BROWSER)).toBe("closed")

  layout.scroll.set(README, { x: 4, y: 120 })

  expect(layout.scroll.get(README)).toEqual({ x: 4, y: 120 })

  layout.hide()

  expect(layout.opened()).toBe(false)
  expect(layout.state(README)).toBe("active")

  layout.toggle()

  expect(layout.opened()).toBe(true)
})
