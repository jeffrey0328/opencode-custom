import { createMemo, For, Show, type JSX } from "solid-js"
import { TitlebarItem } from "@opencode/plugin/gui"
import { Icon } from "@opencode/ui/icon"
import { Menu } from "@opencode/ui/menu"
import { MenuScroll } from "@opencode/ui/menu-scroll"
import { useLanguage } from "@/runtime/i18n/language"
import { useCurrentRoute } from "@/shell/state/layout"
import { usePluginHost } from "./host"
import { createPluginPages, pluginPageKey } from "./pages"
import { Contribution } from "./render"
import { createPageVisibility } from "./page-visibility"

export function createWorkspacePages() {
  const host = usePluginHost()
  const pages = createPluginPages()
  const route = useCurrentRoute()
  const visibility = createPageVisibility()

  const available = createMemo(() => {
    const items = host.items(TitlebarItem)

    return pages.list().filter((page) => {
      const links = items.filter((item) => item.plugin === page.plugin && item.value.page === page.value.id)

      return !links.length || links.some((item) => !item.value.sessionOnly || route().type === "session")
    })
  })

  const list = createMemo(() =>
    available()
      .filter((item) => visibility.visible(pluginPageKey(item.plugin, item.value.id)))
      .map((item) => ({ key: pluginPageKey(item.plugin, item.value.id), title: item.value.title })),
  )

  return {
    list,
    render: (key: string, close: () => void): JSX.Element => {
      const item = createMemo(() => available().find((page) => pluginPageKey(page.plugin, page.value.id) === key))

      return (
        <Show when={item()} keyed>
          {(page) => <Contribution plugin={page.plugin}>{() => page.value.render({ close })}</Contribution>}
        </Show>
      )
    },
  }
}

export function WorkspacePageMenu(props: { onOpen: (key: string) => void; selected?: boolean }) {
  return <PageMenu onOpen={props.onOpen} side="right" selected={props.selected} />
}

export function WorkspacePageSidebarMenu(props: { onOpen: (key: string) => void }) {
  return <PageMenu onOpen={props.onOpen} side="left" />
}

function PageMenu(props: { onOpen: (key: string) => void; side: "left" | "right"; selected?: boolean }) {
  const language = useLanguage()
  const pages = createWorkspacePages()

  return (
    <Menu placement={props.side === "left" ? "right-start" : "bottom-end"} gutter={7}>
      <Menu.Trigger
        aria-pressed={props.selected}
        class={
          props.side === "left"
            ? "conversation-action font-[550]"
            : "flex h-9 shrink-0 items-center gap-1.5 rounded-[10px] px-2 hover:bg-v2-overlay-simple-overlay-hover"
        }
        title={props.side === "right" ? language.t("desktop.extensions.openRight") : undefined}
      >
        <Icon name={props.side === "left" ? "grid-plus" : "plus"} />
        {language.t("desktop.extensions")}
        <Show when={props.side === "left"}>
          <Icon name="chevron-right" class="ms-auto" />
        </Show>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content class="bean-flyout bean-flyout-extensions">
          <Menu.Group>
            <Menu.GroupLabel>
              {language.t(props.side === "left" ? "desktop.extensions.openTab" : "desktop.extensions.openRight")}
            </Menu.GroupLabel>
            <MenuScroll viewportClass="p-[7px] pt-0">
              <For
                each={pages.list()}
                fallback={<Menu.Item disabled>{language.t("desktop.extensions.empty")}</Menu.Item>}
              >
                {(page) => <Menu.Item onSelect={() => props.onOpen(page.key)}>{page.title}</Menu.Item>}
              </For>
            </MenuScroll>
          </Menu.Group>
        </Menu.Content>
      </Menu.Portal>
    </Menu>
  )
}
