import type { ConfigProvider } from "@opencode/schema/config/provider"
import type { ModelVerificationStatus } from "./model-verification"

type Parameters = ConfigProvider.ModelParameters

export function unverifiedModels(ids: readonly string[], statuses: Readonly<Record<string, ModelVerificationStatus>>) {
  return ids.filter((id) => statuses[id] !== "ok")
}

export type LibraryOperation =
  | { type: "discover"; providerID: string }
  | { type: "suggest"; providerID: string; id: string }
  | { type: "models.save"; providerID: string; models: Readonly<Record<string, ConfigProvider.ModelEntry>> }
  | { type: "models.delete"; providerID: string; id: string }
  | {
      type: "models.resolve"
      providerID: string
      models: Readonly<
        Record<string, { manual?: Parameters; personal?: Parameters; discovered?: Parameters; visible: boolean }>
      >
    }
  | { type: "library.save"; id: string; parameters: Parameters | null }

export type LibraryState =
  | { status: "idle"; next: number; error?: unknown }
  | { status: "running"; next: number; attempt: number; operation: LibraryOperation }
  | { status: "disposed"; next: number }

export type LibraryEvent =
  | { type: "start"; operation: LibraryOperation }
  | { type: "success"; attempt: number }
  | { type: "failure"; attempt: number; error: unknown }
  | { type: "timeout"; attempt: number }
  | { type: "connection.changed" }
  | { type: "dispose" }

export function transitionLibrary(state: LibraryState, event: LibraryEvent): LibraryState {
  if (event.type === "dispose") return state.status === "disposed" ? state : { status: "disposed", next: state.next }

  if (event.type === "connection.changed") {
    if (state.status === "idle" && state.error !== undefined) return { status: "idle", next: state.next }

    if (state.status !== "running") return state

    if (
      state.operation.type !== "discover" &&
      state.operation.type !== "suggest" &&
      state.operation.type !== "models.resolve"
    )
      return state

    return { status: "idle", next: state.next }
  }

  if (event.type === "start") {
    // Preview requests never block an edit or a save. Writes still own the form until they settle.
    if (state.status === "disposed" || (state.status === "running" && state.operation.type !== "suggest")) return state

    return { status: "running", next: state.next + 1, attempt: state.next, operation: event.operation }
  }

  if (state.status !== "running" || state.attempt !== event.attempt) return state

  if (event.type === "success") return { status: "idle", next: state.next }

  return { status: "idle", next: state.next, error: event.type === "failure" ? event.error : "timeout" }
}
