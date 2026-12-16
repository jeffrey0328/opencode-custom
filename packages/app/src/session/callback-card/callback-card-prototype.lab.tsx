// Design prototype for the inline callback card (回调卡). Not production code and not in any production registry.
//
// Background callbacks arrive as synthetic messages and read inside the conversation timeline as one inline card:
// a summary row per callback, stacked and height-bounded inside the card, expanded on arrival. Clicking an entry
// opens the full report in a dialog; collapsing the card leaves its folded row in the timeline.
//
// States:
//   CallbackArrival  — one finished callback, card expanded in the timeline.
//   CallbackStack    — several callbacks stacked as entries of one card.
//   CallbackCollapsed — the card collapsed to its folded row (the prototype's collapse control does it in the app).
//
// The control strip under the header is prototype-only: it appends callbacks so the stacking and dialog flows can be
// demoed and recorded.

import type { SessionMessageInfo } from "@opencode/client/promise"
import type { SessionDocument } from "@opencode/session-ui/document"
import { CURRENT_SESSION_ID, CurrentSessionProviders, LAB_MODEL, LAB_TIME } from "@opencode/session-ui/lab"
import { SessionTimeline } from "@opencode/session-ui/timeline"
import { Icon } from "@opencode/ui/icon"
import { Button } from "@opencode/ui/button"
import { SessionPanelFrame, SessionRouteFrame } from "@/session/session-frame"
import { createMemo } from "solid-js"
import { createStore } from "solid-js/store"

const conversation: SessionMessageInfo[] = [
  {
    id: "msg_cb_user",
    type: "user",
    text: "启动后台全量测试，再派一个子代理核对本周的 API 变更，完成后回调本会话。",
    time: { created: LAB_TIME + 1_000 },
    metadata: { agent: "build", model: LAB_MODEL },
  },
  {
    id: "msg_cb_assistant",
    type: "assistant",
    agent: "build",
    model: LAB_MODEL,
    content: [
      {
        type: "text",
        text: "好的。后台命令和子代理已经启动；结果到达后会以内嵌回调卡通知你，不会阻塞当前对话。",
      },
    ],
    time: { created: LAB_TIME + 1_500, completed: LAB_TIME + 3_000 },
  },
]

function subagentCallback(id: string, description: string, state: "completed" | "error" | "cancelled", body: string) {
  return {
    id,
    type: "synthetic",
    text: `<background-result kind="subagent" sessionID="session_child_review" state="${state}" description="${description}">\n${body}\n</background-result>`,
    description,
    metadata: { source: "subagent", childID: "session_child_review", agent: "review", state },
    time: { created: LAB_TIME + 10_000 },
  } satisfies SessionMessageInfo
}

type ShellCallbackMetadata = {
  source: "shell"
  shellID: string
  state: "completed" | "error" | "cancelled"
  exit?: number
}

function shellCallback(
  id: string,
  command: string,
  state: "completed" | "error" | "cancelled",
  body: string,
  exit?: number,
) {
  const metadata: ShellCallbackMetadata = { source: "shell", shellID: "sh_1", state }

  if (exit !== undefined) metadata.exit = exit

  return {
    id,
    type: "synthetic",
    text: `<background-result kind="shell" id="sh_1" state="${state}" command="${command}">\n${body}\n</background-result>`,
    metadata,
    time: { created: LAB_TIME + 11_000 },
  } satisfies SessionMessageInfo
}

function generationCallback(id: string, description: string, state: "completed" | "error" | "cancelled", body: string) {
  return {
    id,
    type: "synthetic",
    text: `<background-result kind="image" id="job_1" state="${state}">\n${body}\n</background-result>`,
    description,
    metadata: { source: "generate_image", jobID: "job_1", state },
    time: { created: LAB_TIME + 12_000 },
  } satisfies SessionMessageInfo
}

const arrived = subagentCallback(
  "msg_cb_subagent",
  "核对 API 变更",
  "completed",
  "12 个接口核对完成：发现 2 处破坏性变更（会话字段重命名），迁移建议已生成。",
)

const stacked = [
  arrived,
  shellCallback(
    "msg_cb_shell",
    "bun run test:full",
    "error",
    "packages/core 有 3 个用例失败：todo 排序、会话恢复、增量投影。\nExit code: 1",
    1,
  ),
  generationCallback("msg_cb_image", "启动页插图", "cancelled", "画板连接断开，生成已中断；1 张候选图已保存。"),
]

export default {
  title: "OpenCode/Session/Callback card prototype",
  id: "callback-card-prototype",
  parameters: {
    layout: "fullscreen",
    docs: {
      description: {
        component:
          "回调卡设计原型：后台/子代理回调以合成消息投递，在对话时间线内嵌为一张回调卡（条目限高、卡内滚动），收到即展开；点击条目弹窗查看完整内容；收起后时间线留折叠行。",
      },
    },
  },
}

export const CallbackArrival = {
  globals: { theme: "light", locale: "zh" },
  render: () => <CallbackPrototype initial={[arrived]} />,
}

export const CallbackStack = {
  globals: { theme: "light", locale: "zh" },
  render: () => <CallbackPrototype initial={stacked} />,
}

export const CallbackCollapsed = {
  globals: { theme: "light", locale: "zh" },
  render: () => <CallbackPrototype initial={[arrived]} />,
}

function CallbackPrototype(props: { initial: SessionMessageInfo[] }) {
  const [state, setState] = createStore({ callbacks: [...props.initial] })

  const document = createMemo<SessionDocument>(() => ({
    sessionID: CURRENT_SESSION_ID,
    messages: [...conversation, ...state.callbacks],
    status: { type: "idle" },
    diffs: [],
  }))

  return (
    <div class="mx-auto h-screen min-h-[640px] w-full max-w-[1440px] isolate">
      <SessionRouteFrame padded>
        <SessionPanelFrame raised>
          <main class="flex min-h-0 flex-1 flex-col">
            <header class="flex min-h-14 shrink-0 items-center justify-between gap-4 border-b border-v2-border-border-base px-4 py-2">
              <div class="flex min-w-0 items-center gap-3">
                <span class="flex size-8 shrink-0 items-center justify-center rounded-md bg-background-stronger text-icon-base">
                  <Icon name="folder" />
                </span>
                <div class="min-w-0">
                  <h1 class="truncate text-14-medium text-text-strong">回调卡设计原型</h1>
                  <p class="truncate text-12-regular text-text-weak">
                    callback-card-prototype · 回调内嵌时间线为一张卡，点击条目弹窗看全文
                  </p>
                </div>
              </div>
            </header>
            {/* Prototype-only controls: append callbacks so the stacking and dialog flows can be demoed. */}
            <div class="flex shrink-0 items-center gap-2 border-b border-v2-border-border-base px-4 py-2">
              <Button
                variant="ghost"
                size="small"
                onClick={() => setState("callbacks", (items) => [...items, arrived])}
              >
                收到子代理回调
              </Button>
              <Button
                variant="ghost"
                size="small"
                onClick={() => setState("callbacks", (items) => [...items, stacked[1]!])}
              >
                收到后台命令回调
              </Button>
              <Button
                variant="ghost"
                size="small"
                onClick={() => setState("callbacks", (items) => [...items, stacked[2]!])}
              >
                收到生成任务回调
              </Button>
            </div>
            <CurrentSessionProviders document={document()}>
              <div class="flex min-h-0 flex-1">
                <section class="flex min-w-0 flex-1 flex-col bg-v2-background-bg-base">
                  <div class="min-h-0 flex-1 overflow-y-auto">
                    <div class="py-6">
                      <SessionTimeline document={document()} class="mx-auto w-full max-w-[840px]" />
                    </div>
                  </div>
                </section>
              </div>
            </CurrentSessionProviders>
          </main>
        </SessionPanelFrame>
      </SessionRouteFrame>
    </div>
  )
}