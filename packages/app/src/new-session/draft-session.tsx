import { createMemo } from "solid-js"
import type { BackgroundTask, MountedSession, SessionScreen } from "@opencode/plugin/gui"
import { tabKey, useTabs } from "@/shell/tabs/tabs"
import { sessionInWorkspace, sessionProject } from "@/session/model"
import { pathKey } from "@/workspaces/path-key"
import { useServer } from "@/runtime/server/current"
import { useWorkspaceLocation } from "@/workspaces/location"
import {
  createScreenComposer,
  useScreenComments,
  useScreenFiles,
  useScreenServerRef,
  type ScreenPrompt,
} from "@/runtime/plugin/screen-models"

const noTasks: readonly BackgroundTask[] = []

/** What the draft's composer view gives the plugins' `Composer`: its prompt takes focus; nothing is quoted or sent. */
export type DraftPrompt = {
  focus(): void
  focused(): boolean
}

/**
 * A draft as the panels that opt into drafts see it. `view` is a `MountedSession` with no session yet: `id` is empty
 * and `key` has the draft form, and every other member reads the draft route's own state, the directory it shows
 * included. `screen` is that route's file, comment and composer models.
 */
export function createDraftSession(input: { draftID: string; prompt: DraftPrompt }) {
  const server = useServer()
  const tabs = useTabs()
  const location = useWorkspaceLocation()
  const serverRef = useScreenServerRef()
  const visit = {}
  // Read once at setup: promoting the draft replaces its tab before the route leaves, and a reactive read here
  // would throw for the missing tab while this screen is still mounted.
  const tab = tabKey(tabs.draft(input.draftID))

  const view = createMemo<MountedSession>((previous) => {
    const directory = location().directory

    if (previous?.directory === directory) return previous

    // Only a project opened at this exact directory; a draft in a project subfolder has none.
    const listedProject = createMemo(() => {
      const key = pathKey(directory)

      return server.ctx.projects
        .list()
        .find((item) => pathKey(item.worktree) === key || item.sandboxes?.some((sandbox) => pathKey(sandbox) === key))
    })

    return Object.freeze({
      key: `${server.key}\ndraft:${input.draftID}`,
      id: "",
      tab,
      visit,
      server: serverRef,
      pending: false,
      get location() {
        return { directory }
      },
      get project() {
        return server.ctx.projects.forDirectory(directory) ?? sessionProject(server.ctx.data, undefined, directory)
      },
      get listedProject() {
        return listedProject()
      },
      directory,
      get local() {
        return !sessionInWorkspace(server.ctx.sync.data.project, undefined, directory)
      },
      background: noTasks,
    })
  })

  const prompt: ScreenPrompt = {
    quotable: () => false,
    focus: () => input.prompt.focus(),
    focused: () => input.prompt.focused(),
    // Nothing is sent from a draft's side region: sending its prompt is what starts the conversation.
    delivery: () => undefined,
    send: () => undefined,
  }

  const screen: SessionScreen = Object.freeze({
    file: useScreenFiles(),
    comment: useScreenComments(),
    composer: createScreenComposer({ prompt: () => prompt, child: () => false }),
  })

  return { view, screen }
}

export type DraftSession = ReturnType<typeof createDraftSession>
