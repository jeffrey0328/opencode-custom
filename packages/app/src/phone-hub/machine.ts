export type Mode =
  | { type: "idle" }
  | { type: "scanning" }
  | { type: "confirm"; id: string }
  | { type: "saving"; id?: string }
  | { type: "error"; key: "phoneHub.error" | "phoneHub.cameraError" | "phoneHub.invalidCode" }

type Event =
  | { type: "remove"; id: string }
  | { type: "scan" | "cancel" | "pair" | "saved" | "failed" | "invalid" | "camera" }

export function transition(mode: Mode, event: Event): Mode {
  if (mode.type === "saving") {
    if (event.type === "saved") return { type: "idle" }

    if (event.type === "failed") return { type: "error", key: "phoneHub.error" }

    return mode
  }

  if (event.type === "remove") {
    if (mode.type === "confirm" && mode.id === event.id) return { type: "saving", id: event.id }

    return { type: "confirm", id: event.id }
  }

  if (event.type === "scan") return { type: "scanning" }

  if (event.type === "camera" && mode.type === "scanning") return { type: "error", key: "phoneHub.cameraError" }

  if (event.type === "invalid") return { type: "error", key: "phoneHub.invalidCode" }

  if (event.type === "pair") return { type: "saving" }

  if (event.type === "cancel") return { type: "idle" }

  return mode
}
