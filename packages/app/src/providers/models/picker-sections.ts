import type { ProviderAccount } from "@/settings/providers/accounts"
import { consoleProviderGroup } from "@/providers/catalog/console"
import { isFreeModel } from "./models"

type Model = Parameters<typeof isFreeModel>[0]

type Group<M> = { category: string; items: M[] }

/** The free models' group, when paid OpenCode models are listed too, so the two keep their own collapsed states. */
export const FREE_GROUP_KEY = "free:opencode"

/**
 * Takes the free models out of their provider into a group of their own, which lists last. When OpenCode has no paid
 * models listed, the group keeps OpenCode's own key, so its collapsed state and a reveal of OpenCode still find it.
 */
export function splitFreeModels<M extends Parameters<typeof isFreeModel>[0]>(groups: readonly Group<M>[]) {
  const paid = groups.flatMap((group) => {
    const items = group.items.filter((item) => !isFreeModel(item))

    return items.length > 0 ? [{ ...group, items }] : []
  })

  const items = groups.flatMap((group) => group.items.filter(isFreeModel))

  return {
    groups: paid,
    free:
      items.length > 0
        ? { category: paid.some((group) => group.category === "opencode") ? FREE_GROUP_KEY : "opencode", items }
        : undefined,
  }
}

/**
 * `list`: the section is Free instead of a provider. `workspace`: the section is one provider of
 * the Console workspace's OpenCode group, which its `lead` section heads.
 */
export type PickerSection<M> = {
  key: string
  list?: "free"
  workspace?: "lead" | "sub"
  items: readonly M[]
}

// Within the workspace's group, OpenCode's own models come first and Go's next; the rest keep their order.
function rank(providerID: string) {
  if (providerID === "opencode") return 0

  if (providerID === "opencode-go") return 1

  return 2
}

/**
 * The model picker's sections in display order. The Console workspace's providers list together at the first
 * one's position: OpenCode's own paid models, then Go's, then the workspace's other providers. Free models leave their
 * provider for a group of their own, always last.
 */
export function pickerSections<M extends Model>(input: {
  /** Provider groups in the order the picker lists providers. */
  groups: readonly Group<M>[]
  /** The full Console group, even when its root has no visible models. */
  managed: ReturnType<typeof consoleProviderGroup>
}): PickerSection<M>[] {
  const split = splitFreeModels(input.groups)
  const managed = new Set(input.managed?.providers.map((provider) => provider.id))
  const first = split.groups.findIndex((group) => managed.has(group.category))

  return [
    ...split.groups.flatMap((group, index) => {
      if (!managed.has(group.category)) return [{ key: group.category, items: group.items }]

      if (index !== first) return []

      return split.groups
        .filter((item) => managed.has(item.category))
        .toSorted((a, b) => rank(a.category) - rank(b.category))
        .map((item, order) => ({
          key: item.category,
          workspace: order === 0 ? ("lead" as const) : ("sub" as const),
          items: item.items,
        }))
    }),
    ...(split.free ? [{ key: "free", list: "free" as const, items: split.free.items }] : []),
  ]
}

/**
 * The picker's OpenCode accounts: its sign-in accounts, the active one first. API keys stay in Settings, so an active
 * key lists none.
 */
export function signInAccounts(accounts: readonly ProviderAccount[]) {
  return accounts[0]?.method === "oauth" ? accounts.filter((account) => account.method === "oauth") : []
}
