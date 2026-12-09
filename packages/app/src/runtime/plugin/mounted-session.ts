import {
  batch,
  createMemo,
  createEffect,
  createRenderEffect,
  createRoot,
  createSignal,
  getOwner,
  on,
  onCleanup,
  untrack,
  type Accessor,
} from "solid-js"
import type { BackgroundTask, MountedSession, SessionScreen } from "@opencode/plugin/gui"
import { sessionInWorkspace, sessionProject, type SessionModel } from "@/session/model"
import { pathKey } from "@/workspaces/path-key"
import { useServer } from "@/runtime/server/current"
import { usePluginAttachment } from "./host-apis"
import {
  createScreenComposer,
  useScreenComments,
  useScreenFiles,
  useScreenServerRef,
  type ScreenPrompt,
} from "./screen-models"

export type { ScreenPrompt } from "./screen-models"

/** The root of the routed session's object, which ends when the screen routes another session. */
type ObjectRoot = { dispose?: () => void }

/**
 * The routed session as plugins see it: one frozen object per routed session, a new one each time the screen
 * routes another session, and the `SessionScreen` that owns the route-following files, comments and composer.
 */
export function createMountedSession(session: SessionModel) {
  const server = useServer()
  const attachment = usePluginAttachment()
  // The composer region owns background tasks and is created after the view.
  const [background, setBackground] = createSignal<Accessor<readonly BackgroundTask[]>>()
  // The screen's composer view, created after this object, says whether it takes quotes, focuses its prompt and sends
  // one attached part.
  const [prompt, setPrompt] = createSignal<ScreenPrompt>()

  const serverRef = useScreenServerRef()

  // One object while this screen is mounted, whichever session it routes: its models follow the route.
  const screen: SessionScreen = Object.freeze({
    file: useScreenFiles(),
    comment: useScreenComments(),
    composer: createScreenComposer({ prompt, child: session.data.isChild }),
  })

  const owner = getOwner()
  const root: ObjectRoot = {}

  onCleanup(() => root.dispose?.())

  const create = (input: { id: string; directory: string; tab: string; visit: object }): MountedSession => {
    const id = input.id
    const directory = input.directory
    const info = () => server.ctx.data.session.get(id)

    // Global sync adds the worktrees found on disk. Raw metadata stands in until global sync lists the project.
    const project = createMemo(() => {
      const value = info()

      return (value && server.ctx.projects.forSession(value)) || sessionProject(server.ctx.data, value, directory)
    })

    // Only a project opened at this exact directory; a session in a project subfolder has none.
    const listedProject = createMemo(() => {
      const key = pathKey(directory)

      return server.ctx.projects
        .list()
        .find((item) => pathKey(item.worktree) === key || item.sandboxes?.some((sandbox) => pathKey(sandbox) === key))
    })

    const local = createMemo(() => !sessionInWorkspace(server.ctx.sync.data.project, info(), directory))

    const view: MountedSession = Object.freeze({
      key: `${server.key}\n${id}`,
      id,
      tab: input.tab,
      visit: input.visit,
      server: serverRef,
      get pending() {
        return server.ctx.data.session.creating(id)
      },
      get location() {
        return info()?.location
      },
      get project() {
        return project()
      },
      get listedProject() {
        return listedProject()
      },
      directory,
      get local() {
        return local()
      },
      // The composer region serves the routed session only.
      get background() {
        return mounted() === view ? (background()?.() ?? noTasks) : noTasks
      },
    })

    return view
  }

  // One object for each routed session, and for the same session once it moves to another directory or its shell tab
  // is known: its fields never change. A moment without an id keeps the last one. A move is the same routing visit.
  const mounted = createMemo<MountedSession>((previous) => {
    const id = session.identity.sessionID() ?? ""
    const directory = session.workspace.directory()
    const tab = session.layout.tabKey() ?? ""

    if (previous && !id) return previous

    if (previous && previous.id === id && previous.directory === directory && previous.tab === tab) return previous

    const visit = previous?.id === id ? previous.visit : {}

    return untrack(() =>
      createRoot((dispose) => {
        root.dispose?.()
        root.dispose = dispose

        return create({ id, directory, tab, visit })
      }, owner),
    )
  })

  // The session's declared stores start loading now, before its regions read them.
  createRenderEffect(on(mounted, (view) => attachment.preload(view)))
  // Publish both after render, with the original session-mount timing. Renders receive their own screen directly;
  // only global observers need this attachment. One batch prevents exposing a view on another screen.
  createEffect(() =>
    batch(() => {
      onCleanup(attachment.screen(screen))
      onCleanup(attachment.mount(mounted))
    }),
  )

  return {
    screen,
    view: mounted,
    bindBackground: (tasks: Accessor<readonly BackgroundTask[]>) => setBackground(() => tasks),
    bindPrompt: (value: ScreenPrompt) => setPrompt(() => value),
  }
}

const noTasks: readonly BackgroundTask[] = []
