import { describe, expect, test } from "bun:test"
import type { SessionMessageInfo } from "@opencode/client/promise"
import { conversationWebLinks, isLocalWebAddress, OPENED_WEB_LIMIT, recordOpenedWebLink } from "./phone-web"

describe("conversationWebLinks", () => {
  test("lists links newest first, strips trailing punctuation, and keeps each address once", () => {
    const messages = [
      {
        id: "msg_user",
        type: "user",
        text: "see https://a.example/x, and http://b.example.",
        time: { created: 1 },
      },
      {
        id: "msg_reply",
        type: "assistant",
        agent: "build",
        model: { id: "test", providerID: "opencode" },
        content: [{ type: "text", text: "again https://a.example/x and file:///C:/notes.md" }],
        time: { created: 2, completed: 3 },
      },
    ] satisfies SessionMessageInfo[]

    expect(conversationWebLinks(messages)).toEqual([
      "file:///C:/notes.md",
      "https://a.example/x",
      "http://b.example",
    ])
  })
})

describe("isLocalWebAddress", () => {
  test("treats this machine, its private network and files as local", () => {
    const local = ["http://localhost:3000", "http://127.0.0.1:8080", "http://192.168.1.5", "http://172.20.0.3", "file:///C:/x"]
    const remote = ["https://example.com", "http://172.32.0.1", "https://110.example.com"]

    expect(local.map(isLocalWebAddress)).toEqual(local.map(() => true))
    expect(remote.map(isLocalWebAddress)).toEqual(remote.map(() => false))
  })
})

describe("recordOpenedWebLink", () => {
  test("moves a reopened address to the front and caps the list", () => {
    const full = Array.from({ length: OPENED_WEB_LIMIT }, (_, index) => ({
      url: `https://n.example/${index}`,
      openedAt: index,
    }))

    const after = recordOpenedWebLink(full, "https://n.example/3", 999)

    expect(after).toHaveLength(OPENED_WEB_LIMIT)
    expect(after[0]).toEqual({ url: "https://n.example/3", openedAt: 999 })
    expect(after.filter((item) => item.url === "https://n.example/3")).toHaveLength(1)
  })
})
