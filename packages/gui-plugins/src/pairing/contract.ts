import { Schema } from "effect"
import { Ipc } from "@opencode/plugin/gui"

/** The window receives one-time phone invitations. Only main holds the device key and calls the local server. */
export const Pairing = Ipc.define({
  id: "pairing",
  methods: {
    /** Whether this computer is configured to connect to the phone relay. */
    remote: { output: Schema.Boolean },
    /** Starts or stops this desktop's outbound relay connection. */
    setRemote: { input: Schema.Boolean },
    /** The phone site's base URL while this computer is online, otherwise an empty string. */
    address: { output: Schema.String },
    /** One short-lived invitation for this computer. */
    invite: { output: Schema.Struct({ code: Schema.String, expires_in: Schema.Number }) },
    /** Whether main holds the display sleep blocker. */
    screenActive: { output: Schema.Boolean },
    /** Holds or releases the display sleep blocker, and remembers the choice. */
    setScreenActive: { input: Schema.Boolean },
  },
})
