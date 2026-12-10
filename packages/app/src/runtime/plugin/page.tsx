import { createMemo, onCleanup, onMount, Show } from "solid-js"
import { Button } from "@opencode/ui/button"
import { useLanguage } from "@/runtime/i18n/language"
import { CollapsedSidebarToggleSpace } from "@/shell/sidebar-toggle"
import { useCurrentRoute } from "@/shell/state/layout"
import { useTabs } from "@/shell/tabs/tabs"
import { createPluginPages } from "./pages"
import { Contribution } from "./render"

/** A plugin's full page in the app's main area, at `/plugin/<plugin id>/<page id>`. */
export function PluginPageScreen() {
  const route = useCurrentRoute()
  const tabs = useTabs()
  const pages = createPluginPages()

  const page = createMemo(() => {
    const current = route()

    if (current.type !== "page") return

    return pages.find(current.plugin, current.page)
  })

  let frame: HTMLDivElement | undefined
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : undefined

  onMount(() => frame?.focus({ preventScroll: true }))
  // Focus returns to the opener only while it is lost, so a control the user moved to keeps it.
  onCleanup(() => {
    const active = document.activeElement
    const lost = active === null || active === document.body || !!frame?.contains(active)

    if (opener?.isConnected && lost) opener.focus({ preventScroll: true })
  })

  return (
    <div
      ref={(element) => (frame = element)}
      tabIndex={-1}
      data-slot="plugin-page"
      class="mx-[var(--shell-inline-inset,8px)] mb-[var(--shell-bottom-inset,8px)] mt-[var(--shell-top-inset,8px)] flex min-h-0 flex-1 flex-col self-stretch overflow-hidden rounded-[10px] bg-v2-background-bg-base shadow-[var(--v2-elevation-raised)] outline-none"
    >
      <div data-tauri-drag-region class="flex h-12 shrink-0 items-center gap-2 px-3">
        <CollapsedSidebarToggleSpace />
      </div>
      <div class="flex min-h-0 flex-1 flex-col overflow-hidden">
        <Show when={page()} keyed fallback={<PluginPageUnavailable back={() => tabs.returnFromPage()} />}>
          {(item) => (
            <Contribution plugin={item.plugin}>
              {() => item.value.render({ close: () => tabs.returnFromPage() })}
            </Contribution>
          )}
        </Show>
      </div>
    </div>
  )
}

function PluginPageUnavailable(props: { back: () => void }) {
  const language = useLanguage()

  return (
    <div class="mx-auto flex w-full max-w-[440px] flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
      <h2 class="text-[13px] leading-5 font-[530] tracking-[-0.04px] text-v2-text-text-base">
        {language.t("plugin.page.unavailable")}
      </h2>
      <Button variant="neutral" size="small" onClick={props.back}>
        {language.t("plugin.page.back")}
      </Button>
    </div>
  )
}
