import { Schema } from "effect"
import { Ipc } from "@opencode/plugin/gui"

/**
 * Why turning phone access on could not complete. Each reason has its own retry or guidance copy in the page:
 * - `network`: the relay could not be reached at all.
 * - `rate-limited`: the relay's open enrollment is throttled for this computer; trying again later works.
 * - `enroll-disabled`: the relay's open enrollment is turned off; an administrator must issue a device code.
 * - `revoked`: the relay no longer accepts this computer's device credential; the next attempt registers a new one.
 * - `relay-unavailable`: the relay is reachable but did not serve the computer.
 */
export const RemoteFailure = Schema.Union([
  Schema.Literal("network"),
  Schema.Literal("rate-limited"),
  Schema.Literal("enroll-disabled"),
  Schema.Literal("revoked"),
  Schema.Literal("relay-unavailable"),
])

/** The registration or credential failure itself; see `RemoteFailure`. */
export type RemoteFailure = typeof RemoteFailure.Type

/** The result of turning remote access on: the connection started, or the reason it could not. */
export const RemoteResult = Schema.Union([Schema.Literal("ok"), Schema.Struct({ failed: RemoteFailure })])

/** One short-lived invitation, or why main could not register this computer to ask for one. */
export const Invitation = Schema.Union([
  Schema.Struct({ code: Schema.String, expires_in: Schema.Number }),
  Schema.Struct({ failed: RemoteFailure }),
])

/** The window receives one-time phone invitations. Only main holds the device key and calls the local server. */
export const Pairing = Ipc.define({
  id: "pairing",
  methods: {
    /** Whether this computer is configured to connect to the phone relay. */
    remote: { output: Schema.Boolean },
    /**
     * Starts or stops this desktop's outbound relay connection. Turning it on registers the computer with the
     * relay's open enrollment when it has no working credential yet, then waits for the connection; the result
     * names the failure when it could not turn on.
     */
    setRemote: { input: Schema.Boolean, output: RemoteResult },
    /** The phone site's base URL while this computer is online, otherwise an empty string. */
    address: { output: Schema.String },
    /** One short-lived invitation for this computer, registering it first when its credential is gone. */
    invite: { output: Invitation },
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
  events: {
    /**
     * The relay rejected this computer's device credential and dropped the connection. Main registers a new one
     * on the next setRemote or invite; windows show the revoked guidance meanwhile.
     */
    revoked: Schema.Null,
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