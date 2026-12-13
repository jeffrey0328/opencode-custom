import { batch, onCleanup, untrack, type Accessor } from "solid-js"
import type { Comments, Composer, ComposerDelivery, Files, LineRange, ServerRef } from "@opencode/plugin/gui"
import { useComments } from "@/composer/comments"
import { createComposerEditorActions } from "@/composer/editor/actions"
import { useComposerState } from "@/composer/persistence"
import type { ComposerStateValue } from "@/composer/state"
import { useLocal } from "@/providers/models/selection"
import { useServer } from "@/runtime/server/current"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { isServerIncompatible } from "@/runtime/server/health-machine"
import { useFile } from "@/workspaces/files/model"
import { useWorkspaceLocation } from "@/workspaces/location"
import { useConversations } from "@/shell/conversations"
import {
  createComposerWriteState,
  transitionComposerWrite,
  type ComposerWriteEffect,
  type ComposerWriteEvent,
} from "./composer-write-machine"

/** What a screen's composer view gives plugins' `Composer`. */
export type ScreenPrompt = {
  quotable: Accessor<boolean>
  focus: () => void
  focused: () => boolean
  delivery: Accessor<ComposerDelivery | undefined>
  /** Sends the attached part with this key as its own prompt; does nothing while `delivery` is undefined. */
  send: (key: string, comment: string) => void
}

/** The current server as plugins see it: a ref whose `client`, `data` and `url` follow the live connection. */
export function useScreenServerRef(): ServerRef {
  const server = useServer()
  const servers = useServers()

  return {
    get id() {
      return server.key
    },
    get name() {
      return servers.label(server.conn) || server.key
    },
    get url() {
      return server.ctx.sdk.url
    },
    get password() {
      return server.ctx.sdk.http.password
    },
    get client() {
      return server.ctx.sdk.api
    },
    get data() {
      return server.ctx.data
    },
    get local() {
      return server.isLocal
    },
    get builtin() {
      return ServerConnection.builtin(server.conn)
    },
    get compatible() {
      return !isServerIncompatible(server.health)
    },
    get connected() {
      return server.ctx.sdk.connection.status() === "connected"
    },
  }
}

/** The workspace files of the directory the route shows. */
export function useScreenFiles(): Files {
  const file = useFile()
  const location = useWorkspaceLocation()

  return {
    get root() {
      return location().directory
    },
    ready: file.ready,
    resolve: file.normalize,
    absolute: file.absolute,
    get: file.get,
    missing: file.notFound,
    sync: (path, options) => {
      file.watch(path)

      return file.load(path, options)
    },
    unwatch: file.unwatch,
    exists: file.exists,
    search: (query, options) =>
      options?.kind === "any" ? file.searchFilesAndDirectories(query, options) : file.searchFiles(query, options),
    selection: {
      // SAFETY: the file model returns the view cache's selection for the path, which its schema types as a line range.
      get: (path) => file.selectedLines(path) as LineRange | null | undefined,
      set: (path, range) => void file.setSelectedLines(path, range),
    },
    scroll: {
      get: (path) => ({
        // SAFETY: the file model returns the view cache's offsets for the path, which its schema types as numbers.
        top: file.scrollTop(path) as number | undefined,
        // SAFETY: as above.
        left: file.scrollLeft(path) as number | undefined,
      }),
      set(path, value) {
        if (value.top !== undefined) file.setScrollTop(path, value.top)

        if (value.left !== undefined) file.setScrollLeft(path, value.left)
      },
    },
    tree: {
      list: file.tree.children,
      state: file.tree.state,
      sync: (path, options) => (options?.force ? file.tree.refresh(path) : file.tree.list(path)),
      expand: (path, options) => void file.tree.expand(path, options),
      collapse: (path) => void file.tree.collapse(path),
    },
  }
}

/** The line comments of the route's next prompt, by file. */
export function useScreenComments(): Comments {
  const comments = useComments()
  const commentFile = (id: string) => comments.all().find((item) => item.id === id)?.file

  return {
    list: (path) => (path ? comments.list(path) : comments.all()),
    add: comments.add,
    update(id, text) {
      const path = commentFile(id)

      if (path) comments.update(path, id, text)
    },
    remove(id) {
      const path = commentFile(id)

      if (path) comments.remove(path, id)
    },
    focus: { current: comments.focus, set: (value) => void comments.setFocus(value) },
    active: { current: comments.active, set: (value) => void comments.setActive(value) },
  }
}

/**
 * The composer's write queue. A write before the stored draft loads would replace it, so it waits for the load and
 * then applies to that draft (`composer-write-machine.ts`). Later writes queue behind it to keep call order. Events an
 * effect raises synchronously, such as a write a queued write makes, wait behind that effect.
 */
function createComposerWrites(prompt: ReturnType<typeof useComposerState>) {
  const writes = { state: createComposerWriteState<ComposerStateValue>() }
  const queue: ComposerWriteEvent<ComposerStateValue>[] = []

  const dispatch = (event: ComposerWriteEvent<ComposerStateValue>) => {
    queue.push(event)

    if (queue.length === 1) untrack(drain)
  }

  const drain = () => {
    const event = queue[0]

    if (!event) return

    try {
      const next = transitionComposerWrite(writes.state, event)

      writes.state = next.state
      next.effects.forEach((effect) =>
        Promise.try(() => run(effect)).catch((cause: unknown) =>
          console.error("[plugin] Composer write failed", cause),
        ),
      )
    } finally {
      queue.shift()
    }

    drain()
  }

  const run = (effect: ComposerWriteEffect<ComposerStateValue>) => {
    if (effect.type === "apply") return effect.write(effect.target)

    if (effect.type === "drain") return dispatch({ type: "drain.next", target: effect.target })

    if (effect.type === "observe")
      return void effect.load.then(
        // One batch, so the waiting writes land as one change.
        () => batch(() => dispatch({ type: "loaded", target: effect.target })),
        (cause: unknown) => dispatch({ type: "failed", target: effect.target, cause }),
      )

    console.error("[plugin] Composer draft load failed", effect.cause)
  }

  onCleanup(() => dispatch({ type: "disposed" }))

  return (apply: (draft: ComposerStateValue) => void) =>
    dispatch({
      type: "write",
      target: prompt.capture(),
      load: prompt.ready() ? undefined : prompt.ready.promise,
      write: apply,
    })
}

/**
 * A screen's composer as plugins see it, over the route's stored prompt. `prompt` is what the screen's own composer
 * view adds; while it is undefined nothing can be quoted, delivered or sent. `child` is true for a subagent's session,
 * which has no composer.
 */
export function createScreenComposer(input: {
  prompt: Accessor<ScreenPrompt | undefined>
  child: () => boolean
}): Composer {
  const composer = useComposerState()
  const local = useLocal()
  const write = createComposerWrites(composer)
  const conversations = useConversations()

  // A subagent's session has no composer, so its draft is never sent.
  const edit = (apply: (draft: ReturnType<typeof createComposerEditorActions>) => void) => {
    if (!input.child()) write((target) => apply(createComposerEditorActions(target.store)))
  }

  return {
    text: () =>
      input.child()
        ? ""
        : composer
            .capture()
            .current()
            .map((part) => ("content" in part ? part.content : ""))
            .join(""),
    insert(text) {
      const value = text.replace(/\r\n?/g, "\n")

      if (value) edit((draft) => draft.addText(value))
    },
    setText: (value) => edit((draft) => draft.setText(value.replace(/\r\n?/g, "\n"))),
    model() {
      const item = input.child() ? undefined : local.model.current()

      if (!item) return

      return { providerID: item.provider.id, modelID: item.id, variant: local.model.variant.current() }
    },
    setModel(model) {
      const item = input.child()
        ? undefined
        : local.model.list().find((entry) => entry.provider.id === model.providerID && entry.id === model.modelID)

      if (!item || (model.variant !== undefined && !Object.keys(item.variants ?? {}).includes(model.variant)))
        return false
      // As the model picker selects: the model first, then a variant chosen with it.
      local.model.set({ providerID: model.providerID, modelID: model.modelID }, { recent: true })

      if (model.variant !== undefined) local.model.variant.set(model.variant)

      return true
    },
    setVariant(variant) {
      if (input.child() || !local.model.current()) return false

      if (variant !== undefined && !local.model.variant.list().includes(variant)) return false
      local.model.variant.set(variant)

      return true
    },
    attach: (part) => write((draft) => draft.context.add(part)),
    quotable: () => !!input.prompt()?.quotable(),
    focus(commentID, options) {
      conversations?.workspace.openPage(undefined)

      if (commentID === undefined) return input.prompt()?.focus()

      // Behind the writes still waiting, so it finds a quote an `attach` just before it added.
      write((draft) => {
        const item = draft.context.items().find((entry) => entry.type === "quote" && entry.commentID === commentID)

        if (item) draft.quoteComment.set(item.key, options?.anchor)
      })
    },
    update: (id, patch) => write((draft) => draft.context.updateComment(id, patch)),
    detach: (id) => write((draft) => draft.context.removeComment(id)),
    delivery: () => (input.child() ? undefined : input.prompt()?.delivery()),
    send(commentID) {
      if (input.child()) return

      // Behind the writes still waiting, so it finds a part an `attach` just before it added.
      write((draft) => {
        const item = draft.context.items().find((entry) => entry.commentID === commentID)

        if (item) input.prompt()?.send(item.key, item.comment ?? "")
      })
    },
    focused: () => !!input.prompt()?.focused(),
  }
}
