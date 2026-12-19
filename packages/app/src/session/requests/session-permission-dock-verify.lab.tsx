import type { PermissionRequest } from "@opencode/client/promise"
import { createStore } from "solid-js/store"
import { SessionPermissionDock } from "./session-permission-dock"

// Longer than the three-line preview can show inside the permission card's detail list.
const LONG_COMMAND =
  'git add packages/app/src/session/requests/session-permission-dock.tsx packages/app/src/session/requests/session-permission-dock.css packages/app/src/runtime/i18n/en.ts packages/core/src/permission.ts packages/schema/src/permission.ts packages/app/src/session/requests/permission-machine.ts && git commit -m "feat(app): preview long permission details and add conversation-scoped approval" && git push origin opencode/permission-preview'

const VERY_LONG_COMMAND = Array.from(
  { length: 48 },
  (_, index) => `step-${index + 1} --flag value-${index + 1}`,
).join(" && \\\n  ")

const SAVE_PATTERNS = ["git add *", "git commit *", "git push *"]

function shellRequest(input: {
  id: string
  save?: string[]
  resources?: string[]
  metadata?: PermissionRequest["metadata"]
}): PermissionRequest {
  const base = {
    id: input.id,
    sessionID: "session_verify_permission_dock",
    action: "shell",
    resources: input.resources ?? [LONG_COMMAND],
  }

  return {
    ...base,
    save: input.save,
    metadata: input.metadata,
  }
}

function PermissionDockFixture(props: {
  label: string
  request: PermissionRequest
  newDesktop?: boolean
  connected?: boolean
}) {
  const [decisions, setDecisions] = createStore<{ items: string[] }>({ items: [] })

  return (
    <div
      data-new-desktop={props.newDesktop ? "true" : undefined}
      data-testid="permission-dock-fixture"
      class="flex min-h-screen w-full items-start justify-center bg-v2-background-bg-base px-4 py-10"
    >
      <div class="flex w-full max-w-[760px] flex-col gap-6">
        <div data-testid="scenario" class="text-13-medium text-text-weak">
          {props.label}
        </div>
        <SessionPermissionDock
          request={props.request}
          responding={false}
          newDesktop={props.newDesktop}
          connected={props.connected ?? true}
          device="Local"
          onDecide={(response) => setDecisions("items", (items) => [...items, response])}
        />
        <output data-testid="decisions" class="block font-mono text-13-regular text-text-base">
          {decisions.items.join(", ")}
        </output>
      </div>
    </div>
  )
}

export default {
  title: "OpenCode/Session/Permission dock verify",
  id: "session-permission-dock-verify",
  parameters: {
    layout: "fullscreen",
    docs: {
      description: {
        component:
          "Isolated permission dock fixture: long command preview with hover/click/keyboard full view, saveable and unsaveable approval choices.",
      },
    },
  },
}

export const Saveable = {
  render: () => (
    <PermissionDockFixture
      label="Saveable request · long shell command"
      request={shellRequest({ id: "permission_verify_saveable", save: SAVE_PATTERNS })}
      newDesktop
    />
  ),
}

export const SaveableInput = {
  render: () => (
    <PermissionDockFixture
      label="Saveable tool input · long argument"
      request={shellRequest({
        id: "permission_verify_input",
        save: ["*"],
        resources: [],
        metadata: { input: { command: LONG_COMMAND, description: "Publish the canary build" } },
      })}
      newDesktop
    />
  ),
}

export const VeryLong = {
  render: () => (
    <PermissionDockFixture
      label="Saveable request · command taller than the full view"
      request={shellRequest({
        id: "permission_verify_very_long",
        save: ["*"],
        resources: [VERY_LONG_COMMAND],
      })}
      newDesktop
    />
  ),
}

export const Unsaveable = {
  render: () => (
    <PermissionDockFixture
      label="Unsaveable request · long shell command"
      request={shellRequest({ id: "permission_verify_unsaveable" })}
      newDesktop
    />
  ),
}

export const EmptySave = {
  render: () => (
    <PermissionDockFixture
      label="Unsaveable request · empty save list"
      request={shellRequest({ id: "permission_verify_empty_save", save: [] })}
      newDesktop
    />
  ),
}

export const Disconnected = {
  render: () => (
    <PermissionDockFixture
      label="Disconnected request · saveable"
      request={shellRequest({ id: "permission_verify_disconnected", save: SAVE_PATTERNS })}
      newDesktop
      connected={false}
    />
  ),
}

export const ClassicSaveable = {
  render: () => (
    <PermissionDockFixture
      label="Classic dock · saveable request"
      request={shellRequest({ id: "permission_verify_classic_saveable", save: SAVE_PATTERNS })}
    />
  ),
}

export const ClassicUnsaveable = {
  render: () => (
    <PermissionDockFixture
      label="Classic dock · unsaveable request"
      request={shellRequest({ id: "permission_verify_classic_unsaveable" })}
    />
  ),
}

export const ClassicDisconnected = {
  render: () => (
    <PermissionDockFixture
      label="Classic dock · disconnected request"
      request={shellRequest({ id: "permission_verify_classic_disconnected", save: SAVE_PATTERNS })}
      connected={false}
    />
  ),
}
