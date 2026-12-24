import { afterEach, describe, expect, test } from "bun:test"
import type { SessionInfo } from "@opencode/client/promise"
import { displayName, setNoProjectLocation } from "@opencode/ui/project-avatar"
import { projectForSession } from "@/shell/layout/helpers"

afterEach(() => {
  setNoProjectLocation(undefined)
})

describe("no-project locations", () => {
  test("read as the localized label, never as a folder name", () => {
    setNoProjectLocation({ roots: ["C:\\Users\\me\\Documents\\No Project"], label: "No project" })

    expect(displayName({ worktree: "C:/Users/me/Documents/No Project/" })).toBe("No project")
    expect(displayName({ worktree: "c:\\users\\me\\documents\\no project\\2026-12-24\\09-05-07" })).toBe("No project")
  })

  test("leave every other folder its own name", () => {
    setNoProjectLocation({ roots: ["/home/me/code"], label: "No project" })

    expect(displayName({ worktree: "/home/me/code/repo" })).toBe("repo")
    expect(displayName({ worktree: "/home/me/code-old" })).toBe("code-old")
  })

  test("are not claimed by a project that contains them", () => {
    setNoProjectLocation({ roots: ["/home/me/Documents/No Project"], label: "No project" })
    const documents = { id: "documents", worktree: "/home/me/Documents" }
    // SAFETY: projectForSession reads only projectID and location.directory.
    const session = (directory: string) => ({ projectID: "global", location: { directory } }) as SessionInfo

    expect(
      projectForSession(session("/home/me/Documents/No Project/2026-12-24/09-05-07"), [documents]),
    ).toBeUndefined()
    // A conversation from before folders were named this way still finds its project.
    expect(projectForSession(session("/home/me/Documents/notes"), [documents])).toBe(documents)
  })
})
