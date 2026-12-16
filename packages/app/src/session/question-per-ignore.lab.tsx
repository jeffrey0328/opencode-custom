import type { FormInfo, SessionMessageInfo } from "@opencode/client/promise"
import type { SessionDocument } from "@opencode/session-ui/document"
import { createSignal, Show } from "solid-js"
import { SessionPreview } from "./lab-model"
import { SessionQuestionDockClassic } from "./requests/session-question-dock-classic"
import { SessionQuestionDockWindows } from "./requests/session-question-dock-windows"

export default {
  title: "OpenCode/Session/Question per-ignore",
  id: "session-question-per-ignore",
  parameters: {
    layout: "fullscreen",
    docs: {
      description: {
        component:
          "The question dock with per-question ignore: skip one question of a card, answer the rest, and submit with the ignored marker. The timeline keeps the two receipts apart: a partially ignored answer card and a whole-card dismissal.",
      },
    },
  },
}

const TIME = 1_735_689_600_000

// The pending card: three questions, the second of which the demo ignores.
const threeQuestionRequest = {
  id: "form_question_per_ignore",
  sessionID: "session_question_per_ignore",
  title: "Questions",
  metadata: { kind: "question" },
  fields: [
    {
      key: "q0",
      type: "string",
      title: "方向",
      description: "这次问题卡改造优先做什么？",
      options: [
        { value: "ignore", label: "单题忽略", description: "忽略一题，其余照常回答" },
        { value: "compact", label: "紧凑布局", description: "收紧卡片尺寸与间距" },
      ],
      custom: true,
    },
    {
      key: "q1",
      type: "multiselect",
      title: "范围",
      description: "哪些界面需要一起收紧？",
      options: [
        { value: "windows", label: "Windows 问题卡" },
        { value: "classic", label: "经典问题卡" },
      ],
      custom: true,
    },
    {
      key: "q2",
      type: "string",
      title: "发布",
      description: "改动随哪个版本发布？",
      options: [{ value: "270", label: "黑豆 2.7.0" }],
      custom: true,
    },
  ],
} satisfies FormInfo

// The timeline receipts ask the same three questions the pending card does.
const asked = [
  {
    header: "方向",
    question: "这次问题卡改造优先做什么？",
    options: [
      { label: "单题忽略", description: "忽略一题，其余照常回答" },
      { label: "紧凑布局", description: "收紧卡片尺寸与间距" },
    ],
  },
  {
    header: "范围",
    question: "哪些界面需要一起收紧？",
    options: [{ label: "Windows 问题卡" }, { label: "经典问题卡" }],
  },
  { header: "发布", question: "改动随哪个版本发布？", options: [{ label: "黑豆 2.7.0" }] },
]

const receipts: SessionMessageInfo[] = [
  {
    id: "msg_user_per_ignore",
    type: "user",
    text: "把问题卡改得紧凑一些，并且允许忽略单个问题。",
    time: { created: TIME + 85_000 },
    metadata: { agent: "build", model: { id: "claude-sonnet-4", providerID: "anthropic", variant: "balanced" } },
  },
  {
    id: "msg_assistant_per_ignore",
    type: "assistant",
    agent: "build",
    model: { id: "claude-sonnet-4", providerID: "anthropic", variant: "balanced" },
    content: [
      { type: "text", text: "上一轮我先确认了发布方式，你跳过了其中一题，其余回答已经生效。" },
      {
        type: "tool",
        id: "tool_question_per_ignore_partial",
        name: "question",
        state: {
          status: "completed",
          input: { questions: asked },
          content: [
            {
              type: "text",
              text: 'User has answered your questions: "这次问题卡改造优先做什么？"="已确认", "哪些界面需要一起收紧？"="Skipped", "改动随哪个版本发布？"="黑豆 2.7.0". You can now continue with the user\'s answers in mind.',
            },
          ],
          metadata: { answers: [["已确认"], [], ["黑豆 2.7.0"]], ignored: ["q1"] },
        },
        time: { created: TIME + 86_000, ran: TIME + 86_100, completed: TIME + 87_000 },
      },
      { type: "text", text: "更早的一张卡你选择了整卡中断，那一轮整体作废。" },
      {
        type: "tool",
        id: "tool_question_per_ignore_dismissed",
        name: "question",
        state: {
          status: "error",
          input: { questions: asked },
          error: { type: "aborted", message: "The user dismissed this question" },
        },
        time: { created: TIME + 88_000, ran: TIME + 88_100, completed: TIME + 88_900 },
      },
    ],
    time: { created: TIME + 85_500, completed: TIME + 89_000 },
  },
]

const receiptDocument: SessionDocument = {
  sessionID: "session_question_per_ignore",
  messages: receipts,
  status: { type: "idle" },
  diffs: [],
}

export const Demo = {
  parameters: {
    docs: {
      page:
        "A three-question card: ignore the second question, answer the other two, then submit. The timeline above keeps the partially ignored receipt apart from the whole-card dismissal receipt. Use Reset to try again.",
    },
  },
  render: () => {
    // The lab page has no server to settle the form, so the page closes the card itself on respond.
    const [submitted, setSubmitted] = createSignal<string>()

    return (
      <SessionPreview
        title="问题卡：单题忽略"
        description="黑豆 · question per-ignore"
        document={receiptDocument}
        composerPreview={(finish) => (
          <Show
            when={!submitted()}
            fallback={<p data-slot="demo-result">{submitted()}</p>}
          >
            <SessionQuestionDockClassic
              request={threeQuestionRequest}
              composer
              respond={(action) => {
                const result =
                  action.type === "reply"
                    ? `已提交：${JSON.stringify(action.answer)}，忽略 ${JSON.stringify(action.ignored ?? [])}`
                    : "已整卡中断"

                setSubmitted(result)
                finish(result)
              }}
            />
          </Show>
        )}
      />
    )
  },
}

// The same card in the Windows dock, which the desktop app shows by default; it renders without a connected server.
export const WindowsDock = {
  render: () => (
    <div class="flex min-h-screen items-start justify-center bg-v2-background-bg-base p-10">
      <div class="w-[698px] max-w-full">
        <SessionQuestionDockWindows request={threeQuestionRequest} onSubmit={() => undefined} />
      </div>
    </div>
  ),
}