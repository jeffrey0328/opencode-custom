import { HubGate } from "./index"
import { offerUpdate } from "./toast.fixture"

export default {
  title: "App/Phone/Pair",
  id: "app-phone-pair",
}

/** The pairing screen a scanned QR opens: the phone waits while the computer confirms the request. */
export const Pairing = () => <HubGate children={() => <span />} />

/** An update offer at the unpaired phone entry. */
export const UpdateOffer = () => {
  return (
    <>
      <HubGate children={() => <span />} />
      <button class="fixed bottom-4 left-4" type="button" onClick={offerUpdate}>
        Show update
      </button>
    </>
  )
}
