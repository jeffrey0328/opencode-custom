import { createEffect, createMemo, For, on, Show } from "solid-js"
import { createStore } from "solid-js/store"
import type { FormInfo } from "@opencode/client/promise"
import { DockPrompt } from "@opencode/session-ui/dock-prompt"
import { Markdown } from "@opencode/session-ui/markdown"
import { Button } from "@opencode/ui/button"
import { Icon } from "@opencode/ui/icon"
import { IconButton } from "@opencode/ui/icon-button"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { useSettings } from "@/settings/model"
import { createQuestionDock } from "./question-controller"
import { questionProblem, type QuestionProblem } from "./question-machine"
import { questionEnter } from "./question-keys"
import { fitCustomAnswer } from "./question-submit"
import "./session-question-dock-windows.css"

export function SessionQuestionDockWindows(props: {
  request: FormInfo
  onSubmit: () => void
  active?: boolean
  onActivate?: () => void
}) {
  const language = useLanguage()
  const sdk = useServerSDK()
  const settings = useSettings()
  const form = createQuestionDock({ sdk, language, request: () => props.request, onSubmit: props.onSubmit })
  const [store, setStore] = createStore<{ minimized: boolean; checked?: number }>({ minimized: false })
  const question = createMemo(() => form.questions()[form.tab()])
  const active = () => props.active !== false
  const minimized = () => !active() || store.minimized
  let content: HTMLDivElement | undefined
  let customInput: HTMLTextAreaElement | undefined
  let dockRoot: HTMLDivElement | undefined

  createEffect(
    on(
      active,
      (isActive, wasActive) => {
        if (isActive && wasActive === false) setStore("minimized", false)
      },
      { defer: true },
    ),
  )

  const activate = () => {
    setStore("minimized", false)
    props.onActivate?.()
  }

  createEffect(() => {
    form.tab()

    if (content) content.scrollTop = 0
  })

  createEffect(() => {
    form.draft(form.tab()).customText
    queueMicrotask(() => {
      if (customInput?.isConnected) fitCustomAnswer(customInput)
    })
  })

  const problem = createMemo(() => {
    const item = question()

    if (!item || store.checked !== form.tab()) return

    return questionProblem(item, form.draft(form.tab()))
  })

  const problemText = (issue: QuestionProblem) => {
    if (issue.type === "required") return language.t("session.question.problem.required")

    return language.plural(
      issue.type === "min" ? "session.question.problem.min" : "session.question.problem.max",
      issue.count,
    )
  }

  // Like the design, advancing stays unavailable until the current question has an acceptable answer.
  const unanswered = () => {
    const item = question()

    return !!item && !!questionProblem(item, form.draft(form.tab()))
  }

  const offline = () => sdk.connection.status() !== "connected"
  const disabled = () => form.busy() || offline()
  const last = () => form.tab() >= form.questions().length - 1
  const submitKey = () => (settings.general.questionComposer() ? "enter" : settings.general.questionSubmitKey())
  const advanceLabel = () => (last() ? language.t("ui.common.submit") : language.t("ui.common.next"))
  const ignored = () => form.ignored(form.tab())
  const ignoredCount = createMemo(() => form.questions().reduce((sum, _, index) => sum + (form.ignored(index) ? 1 : 0), 0))

  // Focus the question that just took the tab: its first answer, its typed field, or the advance button.
  const focusQuestion = () => {
    queueMicrotask(() => {
      const option = content?.querySelector<HTMLButtonElement>('[role="option"]')

      if (option) return option.focus({ preventScroll: true })

      if (customInput?.isConnected) return customInput.focus({ preventScroll: true })

      dockRoot?.querySelector<HTMLButtonElement>('[data-slot="windows-question-advance"]')?.focus({ preventScroll: true })
    })
  }

  // Ignoring a question is local: it collapses the question with its marker kept, and moves on. Undoing the ignore
  // brings the question's answers back.
  const toggleIgnore = () => {
    if (form.busy()) return

    const value = !ignored()
    form.ignore(value)

    if (!value) return focusQuestion()

    const next = form.questions().findIndex((_, index) => index > form.tab() && !form.ignored(index))

    if (next < 0)
      return dockRoot?.querySelector<HTMLButtonElement>('[data-slot="windows-question-advance"]')?.focus({ preventScroll: true })

    form.selectTab(next)
    focusQuestion()
  }

  const next = () => {
    if (disabled()) return

    const item = question()

    if (item && questionProblem(item, form.draft(form.tab()))) return setStore("checked", form.tab())

    if (!last()) return form.selectTab(form.tab() + 1)

    const first = form.questions().findIndex((spec, index) => questionProblem(spec, form.draft(index)))

    if (first >= 0) {
      form.selectTab(first)

      return setStore("checked", first)
    }

    form.reply()
  }

  return (
    <div
      ref={(el) => (dockRoot = el)}
      data-component="session-question-dock"
      data-variant="windows"
      data-minimized={minimized() || undefined}
    >
      <DockPrompt
        kind="question"
        collapsed={minimized()}
        header={
          <>
            <div data-slot="question-header-top" onClick={() => minimized() && activate()}>
              <div data-slot="question-header-title">
                <Icon name="help" size="normal" />
                <span>
                  {language.t("session.question.progress", { current: form.tab() + 1, total: form.questions().length })}
                </span>
                <Show when={question()?.options.length}>
                  <span data-slot="question-type">
                    {language.t(question()?.multiple ? "session.question.multiple" : "session.question.single")}
                  </span>
                </Show>
                <Show when={ignoredCount() > 0}>
                  <span data-slot="question-ignored-count">
                    {language.t("session.question.ignoredCount", { count: ignoredCount() })}
                  </span>
                </Show>
              </div>
              <IconButton
                icon={<Icon name="chevron-down" size="normal" />}
                variant="ghost"
                size="normal"
                style={{ transform: minimized() ? "rotate(180deg)" : undefined }}
                aria-expanded={!minimized()}
                aria-label={language.t(minimized() ? "session.question.restore" : "session.question.minimize")}
                onClick={(event) => {
                  event.stopPropagation()

                  if (!active()) return activate()
                  setStore("minimized", (value) => !value)
                }}
              />
            </div>
            <Show when={minimized()}>
              <div data-slot="question-collapsed-title" onClick={activate}>
                {question()?.question ?? ""}
              </div>
            </Show>
          </>
        }
        footer={
          <Show when={!minimized()}>
            <Button variant="ghost" size="normal" disabled={disabled()} onClick={() => !disabled() && form.dismiss()}>
              {language.t("provider.connect.form.skip")}
            </Button>
            <div data-slot="question-footer-actions">
              <Button
                data-slot="windows-question-ignore"
                variant="ghost"
                size="normal"
                disabled={form.busy()}
                onClick={toggleIgnore}
              >
                {ignored() ? language.t("session.question.unignore") : language.t("session.question.ignore")}
              </Button>
              <Show when={form.tab() > 0}>
                <Button
                  variant="ghost"
                  size="normal"
                  disabled={form.busy()}
                  onClick={() => form.selectTab(form.tab() - 1)}
                >
                  {language.t("ui.common.back")}
                </Button>
              </Show>
              <Button
                data-slot="windows-question-advance"
                variant="contrast"
                size="normal"
                disabled={disabled() || unanswered()}
                onClick={next}
              >
                {advanceLabel()}
              </Button>
            </div>
          </Show>
        }
      >
        <Show when={!minimized()}>
          <div ref={(el) => (content = el)} data-slot="windows-question-content" data-scrollable>
            <div data-slot="question-text">
              <Markdown text={question()?.question ?? ""} />
            </div>
            <Show when={ignored()}>
              <div data-slot="windows-question-ignored" role="status">
                {language.t("ui.question.answer.ignored")}
              </div>
            </Show>
            <Show when={problem()}>
              {(issue) => (
                <div data-slot="question-problem" role="status">
                  {problemText(issue())}
                </div>
              )}
            </Show>
            <Show when={!ignored() && question()?.options.length}>
              <div
                role="listbox"
                aria-label={question()?.question}
                aria-multiselectable={question()?.multiple || undefined}
                onKeyDown={(event) => {
                  if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return

                  if (!(event.target instanceof HTMLButtonElement)) return

                  const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="option"]'))
                  const index = buttons.indexOf(event.target)

                  if (
                    !event.altKey &&
                    !event.ctrlKey &&
                    !event.metaKey &&
                    ["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)
                  ) {
                    event.preventDefault()

                    const endpoints = { Home: 0, End: buttons.length - 1 }
                    const target = Object.entries(endpoints).find(([key]) => key === event.key)?.[1]

                    const button =
                      buttons[
                        target ?? (index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length
                      ]

                    if (!button || !content) return
                    button.focus({ preventScroll: true })

                    const row = button.getBoundingClientRect()
                    const bounds = content.getBoundingClientRect()

                    if (row.top < bounds.top) content.scrollTop += row.top - bounds.top

                    if (row.bottom > bounds.bottom) content.scrollTop += row.bottom - bounds.bottom

                    return
                  }

                  const action = questionEnter(event, submitKey())

                  if (!action) return
                  event.preventDefault()

                  if (event.repeat || disabled()) return

                  if (action === "select") return event.target.click()

                  if (!question()?.multiple) event.target.click()
                  next()
                }}
              >
                <For each={question()?.options}>
                  {(option) => (
                    <button
                      type="button"
                      role="option"
                      aria-selected={form.draft(form.tab()).selected.includes(option.value)}
                      data-slot="windows-question-option"
                      disabled={form.busy()}
                      onClick={() => form.pick(option.value)}
                    >
                      <span data-slot="windows-question-mark" data-multiple={question()?.multiple} />
                      <span>{option.label}</span>
                      <Show when={option.description}>
                        <span data-slot="windows-question-description">{option.description}</span>
                      </Show>
                    </button>
                  )}
                </For>
              </div>
            </Show>
            <Show when={!ignored() && question()?.custom}>
              <div
                data-slot="windows-question-custom-row"
                data-chosen={form.draft(form.tab()).customSelected || undefined}
                data-unchosen={
                  (!form.draft(form.tab()).customSelected && !!form.draft(form.tab()).customText.trim()) || undefined
                }
              >
                <Show
                  when={question()?.options.length && form.draft(form.tab()).customText.trim()}
                  fallback={<Icon name="edit" size="normal" />}
                >
                  <button
                    type="button"
                    data-slot="windows-question-custom-toggle"
                    role={question()?.multiple ? "checkbox" : "radio"}
                    aria-checked={form.draft(form.tab()).customSelected}
                    aria-label={language.t("ui.question.custom.answerPlaceholder")}
                    disabled={form.busy()}
                    onClick={() => {
                      if (question()?.multiple && form.draft(form.tab()).customSelected) return form.deselectCustom()
                      form.selectCustom()
                    }}
                  >
                    <Icon name="edit" size="normal" />
                  </button>
                </Show>
                <textarea
                  ref={(el) => {
                    customInput = el
                    queueMicrotask(() => {
                      if (el.isConnected) fitCustomAnswer(el)
                    })
                  }}
                  data-slot="windows-question-custom"
                  rows={1}
                  dir="auto"
                  aria-label={language.t("ui.question.custom.answerPlaceholder")}
                  placeholder={language.t("ui.question.custom.answerPlaceholder")}
                  value={form.draft(form.tab()).customText}
                  disabled={form.busy()}
                  onClick={() => {
                    if (form.draft(form.tab()).customText.trim()) form.selectCustom()
                  }}
                  onKeyDown={(event) => {
                    if (questionEnter(event, submitKey()) !== "submit") return
                    event.preventDefault()

                    if (!event.repeat) next()
                  }}
                  onInput={(event) => form.input(event.currentTarget.value)}
                />
              </div>
            </Show>
          </div>
        </Show>
      </DockPrompt>
    </div>
  )
}
