import { onCleanup, onMount } from "solid-js"
import { usePlugin } from "@opencode/plugin/gui"
import { PairingHost, pairingRemote, type Response } from "../../../lab/mocks/gui-plugins/pairing"
import PairApprove from "./approve"

function PairApproveLab(props: { scenario: Response; name?: string; expiresIn: number }) {
  const ctx = usePlugin()
  const mock = pairingRemote({ enabled: true, response: props.scenario })
  const request = { id: "request-1", name: props.name, kind: "phone", expiresIn: props.expiresIn }
  let dialog: { close: () => void } | undefined

  // The window host opens the confirmation through ctx.dialogs; the lab's stand-in renders it in the dialog stack.
  onMount(() => {
    dialog = ctx.dialogs.open(() => (
      <PairApprove request={request} client={mock.client} close={() => dialog?.close()} />
    ))
  })
  onCleanup(() => dialog?.close())

  return <div data-lab-host />
}

const state = (scenario: Response, name?: string, expiresIn = 60) => ({
  render: () => (
    <PairingHost>
      <PairApproveLab scenario={scenario} name={name} expiresIn={expiresIn} />
    </PairingHost>
  ),
})

export default {
  title: "App/Dialogs/Pair Request",
  id: "app-dialog-pair-request",
}

/** The request is on screen; Approve sends the decision and the dialog ends. */
export const Request = state("Normal", "iPhone")

/** Approve fails once: the error shows beside the buttons, and the retry sends it. */
export const ApprovalFails = state("Approval fails", "iPhone")

/** The decision never answers: the dialog's own approval window ends it. */
export const ApprovalNeverAnswers = state("Approval never answers", "iPhone")

/** A visitor that named itself not at all shows the fallback label. */
export const Anonymous = state("Normal", undefined)