import type { FormInfo } from "@opencode/client/promise"
import { useSettings } from "@/settings/model"
import { SessionQuestionDockClassic } from "./session-question-dock-classic"
import { SessionQuestionDockWindows } from "./session-question-dock-windows"
import { Show } from "solid-js"

export function SessionQuestionDock(props: {
  request: FormInfo
  onSubmit: () => void
  active?: boolean
  onActivate?: () => void
}) {
  const settings = useSettings()

  return (
    <Show
      when={settings.appearance.conversationSidebar()}
      fallback={<SessionQuestionDockClassic {...props} composer={settings.general.questionComposer()} />}
    >
      <SessionQuestionDockWindows {...props} />
    </Show>
  )
}
