import { useDialog, useDialogLayer } from "@opencode/ui/context/dialog"
import { Dialog, DialogBody, DialogHeader, DialogTitleGroup } from "@opencode/ui/dialog"
import { createEffect } from "solid-js"
import { createProviderDialogController } from "@/providers/connect/controller"
import { ProviderSteps } from "@/providers/connect/dialog"
import { useLanguage } from "@/runtime/i18n/language"

/**
 * The sign-in that replaces a subscription connection's credential: the provider's own connect UI, started at the
 * method the old connection used. Completing it reports through `onSignedIn`; the driver closes this dialog and hands
 * the saved models over.
 */
export function ProviderReloginDialog(props: {
  directory?: string
  integrationID: string
  /** The old connection's method, which starts directly even when the provider also accepts an API key. */
  method: "oauth" | "external"
  onSignedIn: () => void
}) {
  const language = useLanguage()
  const dialog = useDialog()
  const layer = useDialogLayer()

  const controller = createProviderDialogController({
    directory: props.directory,
    // The replacement is handed over by the driver, so a finished sign-in neither opens a model list nor closes itself.
    embedded: true,
    connectionOnly: true,
    standalone: true,
    accounts: false,
    selected: () => props.integrationID,
    onSelect: () => undefined,
    onConnected: () => {
      props.onSignedIn()
      dialog.close(layer?.id)
    },
  })

  // A provider that also accepts an API key lists its methods; the sign-in the old connection used starts by itself.
  let autoSelected = false

  createEffect(() => {
    if (autoSelected) return
    const connect = controller.view().connect

    if (connect?.screen !== "methods") return

    const index = connect.methods.findIndex((method) => method.type === props.method)

    if (index < 0) return

    autoSelected = true
    controller.input({ type: "method.selected", index })
  })

  return (
    <Dialog fit preventBackdropDismiss={controller.view().preventBackdropDismiss}>
      <DialogHeader>
        <DialogTitleGroup title={language.t("settings.modelVerification.relogin")} />
      </DialogHeader>
      <DialogBody class="min-h-0 flex-1 overflow-hidden px-2 pb-2">
        <ProviderSteps provider={props.integrationID} controller={controller} />
      </DialogBody>
    </Dialog>
  )
}