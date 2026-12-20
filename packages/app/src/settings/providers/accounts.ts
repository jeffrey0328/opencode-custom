import type { ConnectionInfo, IntegrationInfo } from "@opencode/client/promise"

export type ProviderAccount = Extract<ConnectionInfo, { type: "credential" }>

export type ProviderEnvConnection = Extract<ConnectionInfo, { type: "env" }>

export function providerAccounts(integration: IntegrationInfo | undefined) {
  return integration?.connections.filter((connection): connection is ProviderAccount => connection.type === "credential") ?? []
}

export function providerEnvConnections(integration: IntegrationInfo | undefined) {
  return integration?.connections.filter((connection): connection is ProviderEnvConnection => connection.type === "env") ?? []
}

export function activeProviderAccount(integration: IntegrationInfo | undefined) {
  return providerAccounts(integration)[0]
}

/**
 * The connection a list names beside its service: the active account's own name, and nothing when that name would
 * only repeat the service. One service can hold several subscriptions (Work, Personal), so a second line appears
 * only when the name tells them apart.
 */
export function providerConnectionName(integration: IntegrationInfo | undefined, service: string) {
  const accounts = providerAccounts(integration)
  const active = accounts[0]

  if (!active) return

  const label = providerAccountLabels(accounts).get(active.id) ?? active.label

  // The server names a credential after its integration ("OpenAI", then "OpenAI 2"), which says nothing new.
  if (isServiceName(label, integration?.name ?? service) || label === service) return

  return label
}

function isServiceName(label: string, service: string) {
  if (label === service) return true
  const repeat = label.startsWith(`${service} `) ? label.slice(service.length + 1) : ""

  return /^\d+$/.test(repeat) && Number(repeat) > 1
}

/**
 * The labels an account menu shows: the connection's own name, numbered only where two connections were saved under
 * the same one. The number follows a stable order of the credentials, so switching the active account does not
 * renumber the others. Only the server's label is shown; no key material is ever part of it.
 */
export function providerAccountLabels(accounts: readonly ProviderAccount[]) {
  const groups = Map.groupBy(accounts, (account) => account.label)

  return new Map(
    accounts.map((account): [string, string] => {
      const peers = groups.get(account.label) ?? []

      if (peers.length < 2) return [account.id, account.label]
      const index = [...peers].sort((a, b) => a.id.localeCompare(b.id)).findIndex((peer) => peer.id === account.id)

      return [account.id, `${account.label} (${index + 1})`]
    }),
  )
}
