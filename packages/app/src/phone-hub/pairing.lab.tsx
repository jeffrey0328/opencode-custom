import { HubGate } from "./index"

export default {
  title: "App/Phone/Pair",
  id: "app-phone-pair",
}

/** The pairing screen a scanned QR opens: the phone waits while the computer confirms the request. */
export const Pairing = () => <HubGate children={() => <span />} />