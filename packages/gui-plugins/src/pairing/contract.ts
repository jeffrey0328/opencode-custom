import { Schema } from "effect"
import { Ipc } from "@opencode/plugin/gui"

/**
 * Why turning phone access on could not complete. Each reason has its own retry or guidance copy in the page:
 * - `network`: the relay could not be reached at all.
 * - `rate-limited`: the relay's open enrollment is throttled for this computer; trying again later works.
 * - `device-limit`: the network already holds as many computers as the relay allows; an administrator must free one.
 * - `enroll-disabled`: the relay's open self-registration is off; an administrator must issue a device code.
 * - `revoked`: the relay no longer accepts this computer's device credential; an administrator must issue a new one.
 * - `relay-unavailable`: the relay is reachable but did not serve the computer.
 */
export const RemoteFailure = Schema.Union([
  Schema.Literal("network"),
  Schema.Literal("rate-limited"),
  Schema.Literal("device-limit"),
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

/** How a pending pairing request ended once the computer decided it. */
export const PairOutcome = Schema.Union([
  Schema.Literal("approved"),
  Schema.Literal("rejected"),
  Schema.Literal("expired"),
])

/** The outcome itself; see `PairOutcome`. */
export type PairOutcome = typeof PairOutcome.Type

/** The window receives one-time phone invitations. Only main holds the device key and calls the local server. */
export const Pairing = Ipc.define({
  id: "pairing",
  methods: {
    /** Whether this computer is configured to connect to the phone relay. */
    remote: { output: Schema.Boolean },
    /**
     * Starts or stops this desktop's outbound relay connection, then waits for it. A computer without a working
     * credential registers one with the relay's open enrollment first; the result names the failure when the relay
     * refuses it, and a revoked credential is never replaced by itself.
     */
    setRemote: { input: Schema.Boolean, output: RemoteResult },
    /** The phone site's base URL while this computer is online, otherwise an empty string. */
    address: { output: Schema.String },
    /** One short-lived invitation for this computer, which its owner confirms from the phone side. */
    invite: { output: Invitation },
    /** Approve one pending pairing request; answers with how the relay settled it. */
    approvePairing: { input: Schema.Struct({ id: Schema.String }), output: PairOutcome },
    /** Refuse one pending pairing request; answers with how the relay settled it. */
    rejectPairing: { input: Schema.Struct({ id: Schema.String }), output: PairOutcome },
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
     * The relay rejected this computer's device credential and dropped the connection. Windows show the revoked
     * guidance; a new credential comes from the relay administrator, not from another attempt.
     */
    revoked: Schema.Null,
    /** A visitor redeemed an invitation and waits for this computer to approve or refuse the pairing. */
    pairRequest: Schema.Struct({
      id: Schema.String,
      name: Schema.optional(Schema.String),
      kind: Schema.optional(Schema.String),
      expiresIn: Schema.Number,
    }),
    /** A pending pairing request ended without this window deciding it: its approval window or invitation ran out. */
    pairEnded: Schema.Struct({ id: Schema.String, outcome: PairOutcome }),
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