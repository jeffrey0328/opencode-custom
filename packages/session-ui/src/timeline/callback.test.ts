import { describe, expect, test } from "bun:test"
import type { JsonValue, SessionMessageInfo } from "@opencode/client/promise"
import { callbackEntry } from "./callback"

const LAB_TIME = 1_735_689_600_000

function synthetic(message: {
  id: string
  text: string
  description?: string
  metadata: Record<string, JsonValue>
}): SessionMessageInfo {
  return {
    id: message.id,
    type: "synthetic",
    text: message.text,
    description: message.description,
    metadata: message.metadata,
    time: { created: LAB_TIME },
  }
}

describe("callback entry parsing", () => {
  test("reads a subagent report's task, child and state", () => {
    const message = synthetic({
      id: "msg_sub",
      text: '<background-result kind="subagent" sessionID="ses_child" state="completed" description="Map the inbox">\nFound it.\n</background-result>',
      description: "Map the inbox",
      metadata: { source: "subagent", childID: "ses_child", agent: "explore", state: "completed" },
    })

    expect(callbackEntry(message)).toEqual({
      messageID: "msg_sub",
      kind: "subagent",
      state: "completed",
      time: LAB_TIME,
      body: "Found it.",
      title: "Map the inbox",
      agent: "explore",
      childID: "ses_child",
    })
  })

  test("reads a finished command with its exit code", () => {
    const message = synthetic({
      id: "msg_shell",
      text: '<background-result kind="shell" id="sh_1" state="error" command="bun test">\nfail\nExit code: 7\n</background-result>',
      metadata: { source: "shell", shellID: "sh_1", state: "error" },
    })

    expect(callbackEntry(message)).toMatchObject({
      kind: "shell",
      state: "error",
      command: "bun test",
      shellID: "sh_1",
      exitCode: 7,
      body: "fail\nExit code: 7",
    })
  })

  test("types generation jobs by their source", () => {
    const image = synthetic({
      id: "msg_image",
      text: '<background-result kind="image" id="job_1" state="completed">\nSaved image: /out.png\n</background-result>',
      description: "Image generation",
      metadata: { source: "generate_image", jobID: "job_1", state: "completed" },
    })

    const video = synthetic({
      id: "msg_video",
      text: '<background-result kind="video" id="job_2" state="cancelled">\ncancelled\n</background-result>',
      description: "Video generation",
      metadata: { source: "generate_video", jobID: "job_2", state: "cancelled" },
    })

    const script = synthetic({
      id: "msg_script",
      text: '<background-result kind="codemode" id="cm_1" state="completed">\ndone\n</background-result>',
      description: "Script",
      metadata: { source: "codemode", jobID: "cm_1", state: "completed" },
    })

    expect(callbackEntry(image)).toMatchObject({ kind: "generation", type: "image", jobID: "job_1" })
    expect(callbackEntry(video)).toMatchObject({ kind: "generation", type: "video", state: "cancelled" })
    expect(callbackEntry(script)).toMatchObject({ kind: "generation", type: "script" })
  })

  test("reads watched sessions and webhook events", () => {
    const watched = synthetic({
      id: "msg_watch",
      text: '<background-result kind="session-watch" sessionID="ses_other" state="completed">\nidle\n</background-result>',
      description: "Session ses_other completed",
      metadata: { source: "session.watch", watched: "ses_other", state: "completed" },
    })

    const webhook = synthetic({
      id: "msg_webhook",
      text: "workflow_run finished",
      description: "CI failed on main",
      metadata: { source: "console.watch", events: ["evt_1", "evt_2"] },
    })

    expect(callbackEntry(watched)).toMatchObject({ kind: "session", watched: "ses_other" })
    expect(callbackEntry(webhook)).toMatchObject({
      kind: "webhook",
      events: ["evt_1", "evt_2"],
      title: "CI failed on main",
    })
  })

  test("leaves other synthetic messages and real messages alone", () => {
    const goal = synthetic({
      id: "msg_goal",
      text: "continue the goal",
      metadata: { source: "goal", goalID: "goal_1" },
    })

    const user: SessionMessageInfo = { id: "msg_user", type: "user", text: "hi", time: { created: LAB_TIME } }

    expect(callbackEntry(goal)).toBeUndefined()
    expect(callbackEntry(user)).toBeUndefined()
  })

  test("parses each message object once", () => {
    const message = synthetic({
      id: "msg_once",
      text: '<background-result kind="subagent" sessionID="ses_child" state="completed" description="Map">\nx\n</background-result>',
      metadata: { source: "subagent", childID: "ses_child", state: "completed" },
    })

    expect(callbackEntry(message)).toBe(callbackEntry(message))
  })
})