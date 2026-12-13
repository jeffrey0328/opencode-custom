import { expect, test } from "bun:test"
import { createRoot, createSignal } from "solid-js"
import type { Platform } from "@/runtime/platform/platform"
import { createConversationWorkspace } from "./conversation-workspace"

test("restores each server's workspace for the same project independently", () => {
  localStorage.clear()

  const platform: Platform = {
    platform: "web",
    openExternal: () => {},
    restart: async () => {},
    notify: async () => {},
  }

  createRoot((dispose) => {
    const [key, setKey] = createSignal<string | undefined>("server-a\0project-a")
    const workspace = createConversationWorkspace(key, () => false, platform)
    expect(workspace.ready()).toBe(true)
    workspace.setLeft(320)
    workspace.setRight(450)
    workspace.setLeftOpen(true)
    workspace.setRightOpen(false)
    workspace.setTool("browser")
    workspace.setTabs(["browser", "terminal"])
    setKey("server-b\0project-a")
    workspace.setLeft(260)
    workspace.setRight(380)
    workspace.setLeftOpen(false)
    workspace.setRightOpen(true)
    workspace.setTool("terminal")
    workspace.setTabs(["terminal"])
    dispose()
  })
  createRoot((dispose) => {
    const [key, setKey] = createSignal<string | undefined>("server-a\0project-a")
    const workspace = createConversationWorkspace(key, () => false, platform)
    expect([
      workspace.left(),
      workspace.right(),
      workspace.leftOpen(),
      workspace.rightOpen(),
      workspace.tool(),
      workspace.tabs(),
    ]).toEqual([320, 450, true, false, "browser", ["browser", "terminal"]])
    setKey("server-b\0project-a")
    expect([
      workspace.left(),
      workspace.right(),
      workspace.leftOpen(),
      workspace.rightOpen(),
      workspace.tool(),
      workspace.tabs(),
    ]).toEqual([260, 380, false, true, "terminal", ["terminal"]])
    dispose()
  })
})

test("uses the device default until a project has its own choice", () => {
  localStorage.clear()
  const platform: Platform = { platform: "web", openExternal: () => {}, restart: async () => {}, notify: async () => {} }
  createRoot((dispose) => {
    const [key, setKey] = createSignal<string | undefined>("server-a\0project-a")
    const [initial, setInitial] = createSignal(false)
    const workspace = createConversationWorkspace(key, () => false, platform, initial)
    expect(workspace.rightOpen()).toBe(false)
    workspace.setRightOpen(true)
    setKey("server-a\0project-b")
    expect(workspace.rightOpen()).toBe(false)
    setInitial(true)
    expect(workspace.rightOpen()).toBe(true)
    workspace.setRightOpen(false)
    setKey("server-a\0project-a")
    expect(workspace.rightOpen()).toBe(true)
    setKey("server-a\0project-b")
    expect(workspace.rightOpen()).toBe(false)
    dispose()
  })
})
