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
    /** The individual relay grants that can access this computer. */
    visitors: {
      output: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          name: Schema.optional(Schema.String),
          kind: Schema.optional(Schema.String),
        }),
      ),
    },
    /** Revoke one grant; false means it was already absent. */
    revokeVisitor: { input: Schema.String, output: Schema.Boolean },
    /** Whether main holds the display sleep blocker. */
    screenActive: { output: Schema.Boolean },
    /** Holds or releases the display sleep blocker, and remembers the choice. */
    setScreenActive: { input: Schema.Boolean },
  },
})

/** Paired computers stay listed when offline. The relay grant never crosses IPC. */
export const Computer = Schema.Struct({ id: Schema.String, name: Schema.String })

export const Computers = Ipc.define({
  id: "pairing.computers",
  state: Schema.Struct({
    devices: Schema.Array(Computer),
    endpoint: Schema.optional(Schema.Struct({ url: Schema.String, password: Schema.String })),
  }),
  methods: {
    join: { input: Schema.NonEmptyString },
    remove: { input: Schema.NonEmptyString },
    refresh: {},
  },
})
