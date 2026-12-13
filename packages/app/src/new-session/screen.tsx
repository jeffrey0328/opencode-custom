import { createPromptProjectController } from "@/new-session/project/selector"
import { createMediaQuery } from "@solid-primitives/media"
import { useNewSessionLocationDialog } from "@/new-session/location/dialog"
import { useTabs, type DraftTab } from "@/shell/tabs/tabs"
import { useLayout } from "@/shell/state/layout"
import { useConversations } from "@/shell/conversations"
import { useSearchParams } from "@solidjs/router"
import { Show, createEffect, createMemo, createResource, on, untrack } from "solid-js"
import { createComposerModel } from "@/composer/model"
import { useComposerCommands } from "@/composer/commands"
import { createNewSessionComposerAdapter, createNewSessionStartStore } from "./composer-adapter"
import { createDraftSession } from "./draft-session"
import { DraftReviewToggle, DraftSideRegion, createDraftRegion } from "./draft-region"
import { NewSessionView } from "./view"
import { createNewSessionWorkspaceController } from "./workspace/controller"
import { useNewSessionCommands } from "./commands"
import { createDraftMcpControls } from "./mcp"
import { WorkspaceTabs } from "@/runtime/plugin/workspace"

/** The draft-only Session page. Submitting promotes the draft into a real Session. */
export default function NewSessionPage(props: { draftId: string }) {
  const [search, setSearch] = useSearchParams<{ draftId?: string; prompt?: string }>()
  const tabs = useTabs()
  const layout = useLayout()
  const phone = createMediaQuery("(max-width: 767px)")
  const conversations = useConversations()

  const draftTab = createMemo(() =>
    tabs.store.find((tab): tab is DraftTab => tab.type === "draft" && tab.draftID === search.draftId),
  )

  const workspace = createNewSessionWorkspaceController({
    selectedWorktree: () => draftTab()?.worktree,
    selectedBranch: () => draftTab()?.branch,
    setSelectedWorktree: (worktree) => {
      if (search.draftId) tabs.updateDraft(search.draftId, { worktree })
    },
    setSelectedBranch: (branch) => {
      if (search.draftId) tabs.updateDraft(search.draftId, { branch })
    },
  })

  const start = tabs.state(tabs.draft(props.draftId), "new-session-start", createNewSessionStartStore)

  const mcp = createDraftMcpControls({
    draftID: props.draftId,
    worktree: workspace.selection.value,
    preparing: () => start.view().preparingMcp,
  })

  const composer = createNewSessionComposerAdapter({
    draftID: props.draftId,
    worktree: workspace.selection.value,
    root: workspace.project.root,
    branch: workspace.bar.branch,
    submitted: workspace.selection.remember,
    mcp,
    start,
  })

  const model = createComposerModel(composer.adapter)
  useComposerCommands({ model: composer.model })

  // The side region shows this draft to the panels that opt into drafts, as a session with no session yet.
  const draft = createDraftSession({
    draftID: props.draftId,
    prompt: {
      focus: () => model.restoreFocus(),
      focused: () => !!document.activeElement?.closest('[data-slot="new-session-composer"]'),
    },
  })

  const project = createPromptProjectController({ controls: composer.project })

  const side = createDraftRegion({
    draftID: props.draftId,
    view: draft.view,
    screen: draft.screen,
    hasProject: () => !!project.selected(),
  })

  const location = useNewSessionLocationDialog({ project, workspace, onDone: model.restoreFocus })

  useNewSessionCommands({
    restoreFocus: model.restoreFocus,
    project: {
      empty: project.empty,
      open: () => location(),
    },
    workspace: {
      enabled: workspace.bar.visible,
      cycle: workspace.selection.cycle,
    },
  })
  // Focus once the draft loads. restoreFocus reads the stored cursor, so tracking it here would reapply
  // a stale cursor a frame after every key-up and yank the caret from a key pressed in that frame.
  createEffect(
    on(composer.ready, (ready) => {
      if (!ready) return

      // Search projects opened this draft; the picker returns focus to the composer when it closes.
      if (layout.draft.projectSearch.take(props.draftId)) {
        location()

        return
      }

      const selection = tabs.takeDraftSelection(props.draftId)

      // A draft can finish loading after the user has already focused another control.
      if (
        conversations &&
        document.activeElement !== document.body &&
        document.activeElement !== document.documentElement
      )
        return

      if (selection) {
        model.restoreFocus(selection.start, selection.end, conversations ? { ifUnchanged: true } : undefined)

        return
      }

      if (conversations || !phone())
        model.restoreFocus(undefined, undefined, conversations ? { ifUnchanged: true } : undefined)
    }),
  )
  createEffect(() => {
    if (!composer.ready()) return
    untrack(() => {
      const text = search.prompt

      if (!text) return
      composer.adapter.state.set([{ type: "text", content: text, start: 0, end: text.length }], text.length)
      setSearch({ ...search, prompt: undefined })
    })
  })
  const ready = Promise.resolve()

  const [suspendUntilPromptReady] = createResource(
    () => composer.ready.promise ?? ready,
    (promise) => promise.then(() => true),
  )

  return (
    <div class="relative size-full overflow-hidden flex flex-col">
      {suspendUntilPromptReady()}
      <div class="flex-1 min-h-0 flex flex-col gap-2 px-[var(--shell-inline-inset,8px)] pb-[var(--shell-bottom-inset,8px)] pt-[var(--shell-top-inset,8px)]">
        <Show when={!phone() && conversations?.workspace.key() && project.selected()}>
          <div
            data-slot="session-review-toggle"
            class="absolute top-[var(--shell-top-inset,8px)] end-[var(--shell-inline-inset,8px)] z-30"
            onPointerDown={(event) => event.stopPropagation()}
          >
            <DraftReviewToggle opened={side.opened} onToggle={side.toggle} />
          </div>
        </Show>
        <WorkspaceTabs model={side.workspace} />
        <div data-draft-row class="relative flex-1 min-h-0 flex flex-col md:flex-row gap-2">
          <div
            class="relative z-10 min-w-0 flex-1 flex flex-col min-h-0 h-full"
            style={{ display: side.workspace?.independent() ? "none" : undefined }}
            inert={side.workspace?.independent() || undefined}
          >
            <NewSessionView
              composer={model}
              project={project}
              workspace={workspace}
              location={location}
              reviewToggle={
                conversations ? undefined : <DraftReviewToggle opened={side.opened} onToggle={side.toggle} />
              }
            />
          </div>
          <DraftSideRegion region={side} />
        </div>
      </div>
    </div>
  )
}
