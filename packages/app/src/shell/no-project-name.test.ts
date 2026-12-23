import { describe, expect, test } from "bun:test"
import { displayName, setNoProjectLocation } from "@opencode/ui/project-avatar"

describe("displayName", () => {
  test("reads the no-project folder as its localized label, never as the folder name", () => {
    setNoProjectLocation({ directories: ["C:\\Users\\me\\Documents\\No Project"], label: "No project" })

    expect(displayName({ worktree: "C:/Users/me/Documents/No Project/" })).toBe("No project")
    expect(displayName({ worktree: "C:/Users/me/Documents/No Project" })).not.toBe("No Project")

    setNoProjectLocation(undefined)
  })

  test("keeps the directory name for every other location", () => {
    setNoProjectLocation({ directories: ["/home/me/Documents/No Project"], label: "No project" })

    expect(displayName({ worktree: "/home/me/code/repo" })).toBe("repo")
    expect(displayName({ worktree: "/home/me/Documents/No Project-old" })).toBe("No Project-old")

    setNoProjectLocation(undefined)
  })
})
