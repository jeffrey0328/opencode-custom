import { createEffect, createMemo, onCleanup } from "solid-js"
import { createStore, reconcile } from "solid-js/store"
import type { useLanguage } from "@/runtime/i18n/language"
import { showToast } from "@/shell/notifications/toast"
import type { createDesktopData } from "./data"
import type { createServerSdkContext } from "./client"
import { formatServerError } from "./errors"

/** Where a server keeps its conversations with no project, and the folder the server itself runs in. */
export function createUnassignedFolders(input: {
  sdk: ReturnType<typeof createServerSdkContext>
  data: ReturnType<typeof createDesktopData>
  language: ReturnType<typeof useLanguage>
}) {
  const [store, setStore] = createStore<{
    folders?: { directory: string; defaultDirectory: string; roots: string[] }
    serverDirectory?: string
  }>({})

  const refresh = () =>
    input.sdk.api.experimental.project.unassigned().then(
      (folders) => {
        setStore("folders", reconcile({ ...folders, roots: [...folders.roots] }))
      },
      // An older server has no such endpoint, and no conversations with no project either.
      () => undefined,
    )

  const connected = createMemo(() => input.sdk.connection.status() === "connected")

  createEffect(() => {
    if (!connected()) return
    void refresh()
    // A location with no folder is the one the server runs in.
    void input.sdk.api.location.get().then(
      (location) => setStore("serverDirectory", location.directory),
      () => undefined,
    )
  })
  onCleanup(input.data.on("config.updated", () => void refresh()))

  const draftDirectory = () =>
    input.sdk.api.experimental.project.prepareUnassigned().then(async (folder) => {
      await refresh()

      return folder.directory
    })

  return {
    /** The folder the server runs in, once it answers. */
    serverDirectory: () => store.serverDirectory,
    /** The root new conversations go under, once the server answers. */
    root: () => store.folders?.directory,
    /** Whether the user chose a root other than the default. */
    chosen: () => !!store.folders && store.folders.directory !== store.folders.defaultDirectory,
    /** Every folder that holds conversations with no project. */
    roots: () => store.folders?.roots ?? [],
    refresh,
    /** An existing folder to draft a new conversation in; it gets its own folder when it is sent. */
    draftDirectory,
    /** Opens a new conversation with no project, and reports the error when no folder can hold its draft. */
    draft: (open: (directory: string) => void) =>
      draftDirectory().then(open, (error) =>
        showToast({
          variant: "error",
          title: input.language.t("common.requestFailed"),
          description: formatServerError(error, input.language.t),
        }),
      ),
  }
}
