import type { Data } from "@opencode/client/solid"

/** How many permission requests and questions a session is waiting on you for. */
export function sessionPendingCount(data: Data, sessionID: string) {
  return (data.session.permission.list(sessionID)?.length ?? 0) + (data.session.form.list(sessionID)?.length ?? 0)
}

/** How many requests wait on you across a server's loaded sessions. */
export function serverPendingCount(data: Data) {
  const ids = new Set([...data.session.permission.sessions(), ...data.session.form.sessions()])

  return [...ids].reduce((total, id) => total + sessionPendingCount(data, id), 0)
}
