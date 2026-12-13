import { describe, expect, test } from "bun:test"
import { selectWorkspaceEntry, transitionWorkspace, type WorkspaceState } from "./workspace-machine"

describe("independent workspace", () => {
  test("chooses only among open entries, preferring the active and remembered panels", () => {
    const first = { key: "file:first" }
    const last = { key: "file:last" }
    const open = [first, last]

    expect(selectWorkspaceEntry(open, "other-session", last.key, [first.key])).toBe(last)
    expect(selectWorkspaceEntry(open, first.key, last.key, [])).toBe(first)
    expect(selectWorkspaceEntry([], "other-session", "other-session", [])).toBeUndefined()
  })

  test("switching and closing tabs only returns to the conversation for the selected tab", () => {
    const initial: WorkspaceState = { type: "conversation" }
    const web = transitionWorkspace(initial, { type: "open", key: "web", previousOpen: false, previousKey: "file:one" })
    const terminal = transitionWorkspace(web, { type: "open", key: "terminal", previousOpen: true })
    expect(terminal).toEqual({ type: "independent", key: "terminal", previousOpen: false, previousKey: "file:one" })
    expect(transitionWorkspace(terminal, { type: "close", key: "web" })).toBe(terminal)
    expect(transitionWorkspace(terminal, { type: "close", key: "terminal" })).toEqual(initial)
    expect(transitionWorkspace(web, { type: "back" })).toEqual(initial)
    expect(transitionWorkspace(web, { type: "project.changed" })).toEqual(initial)
  })
})
