import { createSignal, lazy, onCleanup, Suspense } from "solid-js"
import { Command, createKeyed, MenuItem, SettingsPage, type Plugin } from "@opencode/plugin/gui"
import {
  builtinContext,
  BuiltinServer,
  type BuiltinServerEntry,
  BuiltinSidebarItem,
  onIdle,
} from "@opencode/plugin/gui/builtin"
import { Computers, Pairing } from "./contract"
import type definition from "./index"
import { nextNames, visitorLabel } from "./visitor-names"

const setup: Plugin.Setup<typeof definition> = (ctx) => {
  if (!ctx.desktop) return
  const layout = ctx.layout
  const servers = ctx.servers
  const pairing = ctx.use(Pairing)
  const computers = ctx.use(Computers)
  const desktop = () => builtinContext(ctx).conversationSidebar?.() ?? false

  const client = () => {
    const live = computers()

    return live.status === "active" ? live.value : undefined
  }

  const Page = lazy(() => import("./page"))
  const Join = lazy(() => import("./join"))
  const Approve = lazy(() => import("./approve"))
  const Rename = lazy(() => import("./visitor-rename"))
  // Settings rows are small; load them while idle so settings opens without a blank row.
  onCleanup(onIdle(() => void Page.preload()))

  const endpoint = (id: string) => {
    const state = client()?.state()

    if (!state?.endpoint || !state.devices.some((device) => device.id === id)) return

    return { url: `${state.endpoint.url}/${id}`, password: state.endpoint.password }
  }

  // A computer's kept name lives only on this computer; the relay and the other computer never see it.
  ctx.add(BuiltinServer, () => {
    const state = client()?.state()
    const names = ctx.stores.computerNames.value.names

    return {
      ready: state !== undefined,
      entries: (state?.devices ?? []).map((device): BuiltinServerEntry => {
        const http = endpoint(device.id)

        return {
          id: device.id,
          name: visitorLabel({ id: device.id, name: device.name }, names),
          label: ctx.t("computers.label"),
          state: http ? "ready" : "starting",
          http,
          reconnect: async (signal) => {
            signal.throwIfAborted()
            const current = endpoint(device.id)

            if (!current) throw new Error(ctx.t("pair.unavailable"))

            return current
          },
          remove: async () => {
            const api = client()

            if (!api) throw new Error(ctx.t("pair.unavailable"))
            await api.remove(device.id, { signal: ctx.signal })
            // A removed computer takes its kept name with it.
            ctx.stores.computerNames.set({ names: nextNames(ctx.stores.computerNames.value.names, device.id, undefined) })
          },
          rename: () => {
            const dialog = ctx.dialogs.open(() => (
              <Suspense>
                <Rename
                  id={device.id}
                  deviceName={device.name}
                  store={ctx.stores.computerNames}
                  close={() => dialog.close()}
                />
              </Suspense>
            ))
          },
        }
      }),
    }
  })

  // Withdraw the invitation action and its dialog with the main-process generation.
  createKeyed(
    () => desktop() && client(),
    (api) => {
      ctx.add(
        MenuItem,
        (): MenuItem => ({
          menu: "server.add",
          id: "computer",
          title: ctx.t("computers.add"),
          order: -1,
          run: () => {
            const dialog = ctx.dialogs.open(() => (
              <Suspense>
                <Join client={api} close={() => dialog.close()} />
              </Suspense>
            ))
          },
        }),
      )
    },
  )

  // A visitor redeemed an invitation and waits for this computer: confirm it in a dialog, one request at a time.
  // The listener leaves with the pairing generation's run, so a restarted main re-subscribes to its events.
  const pairingClient = () => {
    const live = pairing()

    return live.status === "active" ? live.value : undefined
  }

  createKeyed(
    () => pairingClient(),
    (api) => {
      api.on("pairRequest", (request) => {
        const dialog = ctx.dialogs.open(() => (
          <Suspense>
            <Approve request={request} client={api} close={() => dialog.close()} />
          </Suspense>
        ))
      })
    },
  )

  // The sidebar's row asks the settings page to show the phone code as soon as it can.
  const [phoneQr, setPhoneQr] = createSignal(false)

  createKeyed(
    () => desktop() && pairingClient(),
    () => {
      ctx.add(BuiltinSidebarItem, () => ({
        title: ctx.t("command.title"),
        icon: ctx.icons.pair,
        run: () => {
          setPhoneQr(true)
          layout.settings("pairing")
        },
      }))
    },
  )

  // Only offer this computer, even when another server is selected in the window.
  const local = () =>
    servers
      .list()
      .map((id) => servers.get(id))
      .find((server) => server?.builtin)

  ctx.add(SettingsPage, {
    id: "pairing",
    icon: ctx.icons.pair,
    get title() {
      return ctx.t("title")
    },
    get entries() {
      const pairingEntry = {
        id: "pairing",
        title: ctx.t("title"),
        keywords: "pair device qr phone remote 扫码 手机 配对",
      }

      // Remote access and the display setting exist only while pairing's main side answers.
      if (pairing().status !== "active") return [pairingEntry]

      return [
        pairingEntry,
        {
          id: "settings-remote-access",
          title: ctx.t("remote.title"),
          description: ctx.t("remote.description"),
          keywords: "phone relay",
        },
        {
          id: "settings-keep-screen-active",
          title: ctx.t("screenActive.title"),
          description: ctx.t("screenActive.description"),
          keywords: "display sleep awake local",
        },
      ]
    },
    render: () => (
      <Suspense>
        <Page
          view="phone"
          server={local}
          pairing={pairing}
          desktop={desktop()}
          phoneQr={phoneQr()}
          onPhoneQr={() => setPhoneQr(false)}
        />
      </Suspense>
    ),
  })

  // The desktop's servers page lists this computer's authorized computers below the connectable servers.
  createKeyed(
    () => desktop(),
    () => {
      ctx.add(SettingsPage, {
        id: "pairing-computers",
        page: "servers",
        get title() {
          return ctx.t("visitors.computers.title")
        },
        render: () => (
          <Suspense>
            <Page view="computers" server={local} pairing={pairing} desktop />
          </Suspense>
        ),
      })
    },
  )

  ctx.add(Command, () => ({
    id: "open",
    title: ctx.t("command.title"),
    group: ctx.t("command.category.server"),
    run: () => layout.settings("pairing"),
  }))
}

export default setup
