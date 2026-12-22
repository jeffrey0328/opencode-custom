import { createMemo, For, Show } from "solid-js"
import type { SessionMessageInfo } from "@opencode/client/promise"
import { useLanguage } from "@/runtime/i18n/language"
import { Persist, persisted } from "@/runtime/persistence/storage"
import { MobilePanelDrawer } from "@/shell/mobile-panel-drawer"
import "@/shell/mobile-theme.css"
import { conversationWebLinks, isLocalWebAddress, OpenedWebLinks, recordOpenedWebLink } from "./phone-web"

const sectionHead =
  "px-1.5 text-[0.87em] [font-weight:600] text-[color:var(--phone-muted)]"

const linkRow =
  "flex min-h-[52px] w-full items-center gap-3 rounded-[12px] bg-[color:var(--phone-primary)] px-3 py-2 text-start"

/** The phone's web pages panel for one conversation: its links, and the ones opened from this phone. */
export function PhoneWebPanel(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  conversation: string
  messages: () => readonly SessionMessageInfo[]
  /** Whether older messages are still unloaded, so the list covers only the loaded part. */
  partial: () => boolean
}) {
  const language = useLanguage()
  const [opened, setOpened] = persisted(Persist.global("phone-web-opened"), OpenedWebLinks, {})

  const openLink = (url: string) => {
    setOpened({ [props.conversation]: recordOpenedWebLink(opened[props.conversation] ?? [], url, Date.now()) })
    window.open(url, "_blank", "noopener,noreferrer")
  }

  return (
    <MobilePanelDrawer
      title={language.t("titlebar.mobile.web.title")}
      open={props.open}
      onOpenChange={props.onOpenChange}
    >
      <Show when={props.open}>
        <PanelBody
          conversation={props.conversation}
          links={createMemo(() => conversationWebLinks(props.messages()))}
          partial={props.partial}
          opened={() => opened[props.conversation] ?? []}
          onOpen={openLink}
        />
      </Show>
    </MobilePanelDrawer>
  )
}

function PanelBody(props: {
  conversation: string
  links: () => readonly string[]
  partial: () => boolean
  opened: () => readonly { url: string }[]
  onOpen: (url: string) => void
}) {
  const language = useLanguage()

  return (
    <div data-slot="phone-web-panel" class="flex flex-col gap-3 p-4 text-[length:var(--phone-font-size)] text-[color:var(--phone-fg)]">
      <section class="flex flex-col gap-2">
        <h3 class={sectionHead}>{language.t("titlebar.mobile.web.conversation")}</h3>
        <Show when={props.partial()}>
          <p data-slot="phone-web-partial" class="px-1.5 text-[0.87em] text-[color:var(--phone-muted)]">
            {language.t("titlebar.mobile.web.partialHistory")}
          </p>
        </Show>
        <Show
          when={props.links().length > 0}
          fallback={<p class="px-1.5 text-[color:var(--phone-muted)]">{language.t("titlebar.mobile.web.emptyConversation")}</p>}
        >
          <For each={props.links()}>{(url) => <WebLink url={url} onOpen={props.onOpen} />}</For>
        </Show>
      </section>
      <section class="flex flex-col gap-2">
        <h3 class={sectionHead}>{language.t("titlebar.mobile.web.opened")}</h3>
        <Show
          when={props.opened().length > 0}
          fallback={<p class="px-1.5 text-[color:var(--phone-muted)]">{language.t("titlebar.mobile.web.emptyOpened")}</p>}
        >
          <For each={props.opened()}>{(item) => <WebLink url={item.url} onOpen={props.onOpen} />}</For>
        </Show>
      </section>
    </div>
  )
}

function WebLink(props: { url: string; onOpen: (url: string) => void }) {
  const language = useLanguage()
  const local = () => isLocalWebAddress(props.url)

  return (
    <Show
      when={!local()}
      fallback={
        <div data-slot="phone-web-link" data-local="" class={linkRow} aria-disabled="true">
          <div class="flex min-w-0 flex-1 flex-col gap-0.5">
            <code class="truncate text-[0.87em] text-[color:var(--phone-muted)]">{props.url}</code>
            <span class="text-[0.8em] text-[color:var(--phone-muted)]">{language.t("titlebar.mobile.web.localOnly")}</span>
          </div>
        </div>
      }
    >
      <button type="button" data-slot="phone-web-link" class={linkRow} onClick={() => props.onOpen(props.url)}>
        <span class="min-w-0 flex-1 truncate">{props.url}</span>
      </button>
    </Show>
  )
}
