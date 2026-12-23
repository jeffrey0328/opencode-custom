import type { HomeScrollController } from "../scroll"
import type { HomeSessionSearchController } from "./search"
import type { HomeSessionsController } from "./controller"
import { HomeSessionsView } from "./view"
import { HomeMobileSessions } from "./mobile-list"
import { createMediaQuery } from "@solid-primitives/media"
import { Show, type JSX } from "solid-js"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"

export function HomeSessions(props: {
  sessions: HomeSessionsController
  search: HomeSessionSearchController
  scroll: HomeScrollController
  searchScope?: JSX.Element
  searchInline?: boolean
}) {
  const mobile = createMediaQuery("(max-width: 767px)")
  const global = useGlobal()
  const servers = useServers()

  return (
    <Show when={props.sessions.session.server()}>
      {(server) => (
        <Show
          when={mobile()}
          fallback={
            <HomeSessionsView
              language={props.sessions.copy.language}
              groups={props.search.result.groups()}
              listView={props.sessions.data.listView()}
              onRetry={props.sessions.data.retry}
              desktop={props.sessions.platform.desktop}
              location={props.sessions.location.value}
              onRevealLocations={props.sessions.location.sync}
              showProjectName={props.sessions.session.showProjectName()}
              server={server()}
              canCreateSession={props.sessions.session.canCreate()}
              searchValue={props.search.query.value()}
              searchPlaceholder={props.search.query.placeholder()}
              searchOpen={props.search.query.open()}
              searchInline={props.searchInline}
              searchLoading={props.search.result.loading()}
              searchResults={props.search.result.list()}
              searchActive={props.search.result.active()}
              searchNoResultsLabel={props.search.result.noResultsLabel()}
              titleOpacity={props.scroll.header.titleOpacity}
              isOpenTab={props.sessions.tab.isOpen}
              onCreateSession={props.sessions.session.create}
              onOpenSession={props.sessions.session.open}
              onArchiveSession={props.sessions.session.archive}
              onRenameSession={props.sessions.session.rename}
              onRegenerateSessionTitle={props.sessions.session.regenerateTitle}
              isRegeneratingSessionTitle={props.sessions.session.regeneratingTitle}
              onExportSession={props.sessions.session.export}
              isExportingSession={props.sessions.session.exporting}
              onDeleteSession={props.sessions.session.showDelete}
              onSetHoverTarget={props.scroll.viewport.setHoverTarget}
              onSetThumbTrack={props.scroll.viewport.setThumbTrack}
              onSetContent={props.scroll.header.setContent}
              onSetHeader={props.scroll.header.setHeader}
              onWheel={props.scroll.viewport.containWheel}
              onSetSearchRoot={props.search.element.setRoot}
              onSetSearchInput={props.search.element.setInput}
              onSetSearchList={props.search.element.setList}
              onSearchFocus={props.search.query.focus}
              onSearchBlur={props.search.query.blur}
              onSearchInput={props.search.query.input}
              onSearchClose={props.search.query.close}
              onSearchMove={props.search.result.move}
              onSearchSelectActive={props.search.result.selectActive}
              onSearchHighlight={props.search.result.highlight}
              onSearchSelect={props.search.result.select}
              searchScope={props.searchScope}
            />
          }
        >
          {(_) => {
            const data = () => global.serverCtx(server())?.data
            const device = () => servers.visible.find((conn) => ServerConnection.key(conn) === server())

            const project = () =>
              props.sessions.session.newSessionProject() ?? global.serverCtx(server())?.projects.list()[0]

            return (
              <Show keyed when={data()}>
                {(ctx) => (
                  <HomeMobileSessions
                    records={props.sessions.data.records()}
                    searchRecords={props.sessions.data.searchRecords()}
                    searchOlder={props.sessions.data.searchOlder}
                    lookup={props.sessions.session.lookup}
                    listView={props.sessions.data.listView()}
                    server={server()}
                    device={device() ? servers.label(device()!) : ""}
                    data={ctx}
                    online={global.servers.health[server()]?.type === "healthy"}
                    // A phone has no project picker on the list: the device's first project is the fallback, and
                    // with no project at all the conversation starts in the no-project folder.
                    canCreate
                    onCreate={() =>
                      project()
                        ? props.sessions.session.createIn(project()!.worktree)
                        : props.sessions.session.createWithoutProject()
                    }
                    onOpen={(session) => props.sessions.session.open(session)}
                    onRetry={props.sessions.data.retry}
                  />
                )}
              </Show>
            )
          }}
        </Show>
      )}
    </Show>
  )
}
