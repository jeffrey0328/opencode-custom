import { type Accessor, createMemo } from "solid-js"
import { produce } from "solid-js/store"
import { createSimpleContext } from "@opencode/ui/context"
import { useProviders } from "@/providers/catalog/providers"
import { useIntegrations } from "@/providers/catalog/integrations"
import { useGlobal } from "@/runtime/server/runtime"
import { useServerSDK } from "@/runtime/server/client"
import { ScopedKey } from "@/runtime/server/scope"
import { useSettings } from "@/settings/model"
import { useData } from "@/runtime/server/current"
import { useLanguage } from "@/runtime/i18n/language"
import { showToast } from "@/shell/notifications/toast"
import { createVisibilityQueue } from "./visibility-queue"
import { hiddenOrRemoved } from "./hidden-model"
import { activeProviderAccount } from "@/settings/providers/accounts"

type ModelKey = { providerID: string; modelID: string }

type Visibility = "show" | "hide"

const RECENT_LIMIT = 5

// luxon's diffNow().as("months") used an average month; keep the same window.
const sixMonths = 6 * 30.436875 * 24 * 60 * 60 * 1000

function modelKey(model: ModelKey) {
  return `${model.providerID}:${model.modelID}`
}

export const isFreeModel = (model: {
  provider: { id: string }
  cost?: { input: number; tiers?: readonly { input: number }[] }
}) =>
  model.provider.id === "opencode" &&
  (!model.cost || (model.cost.input === 0 && !model.cost.tiers?.some((tier) => tier.input > 0)))

// The newest release of each family per provider. A free model shares its family and release date with its paid twin,
// so the two are grouped apart. A tie keeps the first model listed.
export function latestModels<T extends { id: string; provider: { id: string }; family?: string; release_date: string }>(
  models: T[],
) {
  return [...Map.groupBy(models, (x) => x.provider.id).values()].flatMap((provider) =>
    [...Map.groupBy(provider, (x) => `${x.family}:${isFreeModel(x)}`).values()].map((group) => {
      const first = group.reduce((best, x) => (x.release_date > best.release_date ? x : best))

      return { modelID: first.id, providerID: first.provider.id }
    }),
  )
}

export function uniqueModels(models: ModelKey[]) {
  const seen = new Set<string>()

  return models.filter((model) => {
    const key = modelKey(model)

    if (seen.has(key)) return false
    seen.add(key)

    return true
  })
}

const createModelsController = (directory: Accessor<string | undefined>) => {
  const providers = useProviders(() => directory())
  const integrations = useIntegrations(() => directory())
  const models = useGlobal().models
  const store = models.store
  const setStore = models.set
  const server = useServerSDK()
  const settings = useSettings()
  const data = useData()
  const language = useLanguage()

  const queue = createVisibilityQueue({
    write: async (key) => {
      await server.api.experimental.config.update(
        {
          experimental: {
            model_credential: key.credentialID,
            model_list: { [key.providerID]: { [key.modelID]: { visible: false } } },
          },
        },
        { signal: AbortSignal.timeout(30_000) },
      )
    },
    sync: async () => {
      const dir = directory()
      const ref = dir ? { directory: dir } : data.location.default()
      data.location.model.invalidate(ref)
      data.location.config.invalidate(ref)
      await Promise.all([data.location.model.sync(ref), data.location.config.sync(ref)])
    },
    error: () => showToast({ variant: "error", title: language.t("common.requestFailed") }),
  })

  const available = createMemo(() =>
    providers.connected().flatMap((p) =>
      Object.values(p.models).map((m) => ({
        ...m,
        provider: p,
      })),
    ),
  )

  // Release dates as epoch ms; an unparseable date is NaN and never counts as recent.
  const release = createMemo(
    () =>
      new Map(
        available().map(
          (model) =>
            [modelKey({ providerID: model.provider.id, modelID: model.id }), Date.parse(model.release_date)] as const,
        ),
      ),
  )

  const latest = createMemo(() =>
    latestModels(
      available().filter((x) => {
        const released = release().get(modelKey({ providerID: x.provider.id, modelID: x.id })) ?? NaN

        return Math.abs(Date.now() - released) < sixMonths
      }),
    ),
  )

  const latestSet = createMemo(() => new Set(latest().map((x) => modelKey(x))))

  // OpenCode's free models (Big Pickle) stay on offer long after release, so they are listed regardless of age or a
  // newer free model in the same family.
  const freeSet = createMemo(
    () =>
      new Set(
        available()
          .filter(isFreeModel)
          .map((x) => modelKey({ providerID: x.provider.id, modelID: x.id })),
      ),
  )

  const visibility = createMemo(() => {
    const map = new Map<string, Visibility>()

    for (const item of store.user) {
      if (item.scope === undefined) map.set(modelKey(item), item.visibility)
    }

    for (const item of store.user) {
      if (item.scope === server.scope) map.set(modelKey(item), item.visibility)
    }

    return map
  })

  const list = createMemo(() =>
    available().map((m) => ({
      ...m,
      name: m.name.replace("(latest)", "").trim(),
      latest: m.name.includes("(latest)"),
    })),
  )

  const find = (key: ModelKey) => list().find((m) => m.id === key.modelID && m.provider.id === key.providerID)

  // A model that is another model served faster or slower ("gpt-5.5-fast") is offered as a speed of that model
  // instead of as an entry of its own. This is the model whose entry stands for it.
  const standard = (key: ModelKey): ModelKey => {
    const base = find(key)?.speed?.base
    const model = base ? { providerID: key.providerID, modelID: base } : undefined

    return model && find(model) ? model : { providerID: key.providerID, modelID: key.modelID }
  }

  const isSpeed = (key: ModelKey) => modelKey(standard(key)) !== modelKey(key)

  // The model's other speeds, slowest first.
  const speeds = (key: ModelKey) => {
    const base = standard(key)

    return list().filter((item) => item.provider.id === base.providerID && item.speed?.base === base.modelID)
  }

  const listed = createMemo(() => list().filter((item) => !isSpeed({ providerID: item.provider.id, modelID: item.id })))

  // Saved entries may name a model at any of its speeds; the lists show each model once.
  const recent = createMemo(() => uniqueModels(models.recent().map(standard)))
  const favorite = createMemo(() => uniqueModels(models.favorite().map(standard)))

  const speed = {
    /** The speed the model runs at; none is its standard speed. */
    of: (key: ModelKey) => (isSpeed(key) ? find(key)?.speed?.id : undefined),
    list: (key: ModelKey) =>
      speeds(key).flatMap((item) => (item.speed ? [{ id: item.speed.id, faster: item.speed.faster }] : [])),
    /** The model that is `key` at a speed; none is its standard speed. */
    model: (key: ModelKey, value: string | undefined): ModelKey | undefined => {
      if (value === undefined) return standard(key)
      const item = speeds(key).find((item) => item.speed?.id === value)

      return item && { providerID: item.provider.id, modelID: item.id }
    },
    /** The model to run when `key` is picked: itself, at the speed last used with it. */
    remembered: (key: ModelKey): ModelKey => {
      const value = store.speed?.[variantKey(key)]

      return (value && !isSpeed(key) && speed.model(key, value)) || key
    },
    remember: (key: ModelKey, value: string | undefined) => {
      const name = variantKey(standard(key))

      if (!store.speed) {
        setStore("speed", { [name]: value })

        return
      }

      setStore("speed", name, value)
    },
  }

  function update(model: ModelKey, state: Visibility) {
    const index = store.user.findIndex(
      (x) => x.scope === server.scope && x.modelID === model.modelID && x.providerID === model.providerID,
    )

    if (index >= 0) {
      setStore("user", index, (current) => ({ ...current, visibility: state }))

      return
    }

    setStore("user", store.user.length, { ...model, scope: server.scope, visibility: state })
  }

  const visibilityKey = (model: ModelKey) => {
    const item = find(model)

    const integration = integrations
      .list()
      .find((entry) => entry.id === (item?.provider.integrationID ?? model.providerID))

    return { ...standard(model), credentialID: activeProviderAccount(integration)?.id }
  }

  const visible = (model: ModelKey) => {
    if (find(model)?.builtinFree) return true

    if (find(model)?.listed) return !queue.pending(visibilityKey(model))
    const key = modelKey(model)
    const state = visibility().get(key)

    if (state === "hide") return false

    if (state === "show") return true

    if (latestSet().has(key) || freeSet().has(key)) return true

    // Models without a parseable release date stay visible.
    return !Number.isFinite(release().get(key) ?? NaN)
  }

  const setVisibility = (model: ModelKey, state: boolean) => {
    if (find(model)?.builtinFree) return

    if (find(model)?.listed) {
      if (!state) queue.hide(visibilityKey(model))

      return
    }

    update(standard(model), state ? "show" : "hide")
  }

  // A hidden or removed listed model changes the selection; a temporarily missing catalog alone must not.
  const resolveSelection = (selected: ModelKey | undefined) => {
    if (!selected) return selected
    const item = find(selected)
    const dir = directory()
    const ref = dir ? { directory: dir } : undefined
    const entries = data.location.config.list(ref)

    const connected = providers.connected().some((provider) => provider.id === selected.providerID)

    const hidden =
      !item &&
      server.connection.status() === "connected" &&
      providers.ready() &&
      entries !== undefined &&
      (!connected || hiddenOrRemoved(entries, selected))

    if (item?.builtinFree) return selected

    if (!hidden) {
      if (!item || !settings.appearance.conversationSidebar()) return selected

      if (
        item.listed
          ? !queue.pending(visibilityKey(selected))
          : visibility().get(modelKey(standard(selected))) !== "hide"
      )
        return selected
    }

    const next = listed().find((item) => visible({ providerID: item.provider.id, modelID: item.id }))

    return next && { providerID: next.provider.id, modelID: next.id }
  }

  // A provider removed from the configuration takes its saved choices with it. The lists keep entries by provider and
  // model rather than by position, so the remaining providers need no renumbering; connecting it again starts clean.
  const forget = (providerID: string) => {
    const legacy = (key: string) => key.startsWith(`${providerID}/`)
    const scoped = ScopedKey.prefix(server.scope, providerID)

    setStore(
      produce((state) => {
        state.user = state.user.filter((item) => item.providerID !== providerID)
        state.recent = state.recent.filter((item) => item.providerID !== providerID)
        state.favorite = state.favorite.filter((item) => item.providerID !== providerID)

        for (const key of Object.keys(state.variant)) if (legacy(key)) delete state.variant[key]

        for (const key of Object.keys(state.speed ?? {})) if (legacy(key)) delete state.speed![key]

        for (const key of Object.keys(state.scopedVariant ?? {}))
          if (key.startsWith(scoped)) delete state.scopedVariant![key]

        for (const key of Object.keys(state.providerNames ?? {}))
          if (key.startsWith(scoped)) delete state.providerNames![key]
      }),
    )
  }

  const push = (model: ModelKey) => {
    const uniq = uniqueModels([model, ...store.recent])

    if (uniq.length > RECENT_LIMIT) uniq.pop()
    setStore("recent", uniq)
  }

  // Newest favorite first, as in the TUI.
  const toggleFavorite = (model: ModelKey) => {
    const key = modelKey(standard(model))
    // An entry saved for the model at another speed is the same favorite.
    const rest = store.favorite.filter((item) => modelKey(standard(item)) !== key)

    setStore(
      "favorite",
      rest.length === store.favorite.length
        ? [{ providerID: model.providerID, modelID: model.modelID }, ...rest]
        : rest,
    )
  }

  const variantKey = (model: ModelKey) => `${model.providerID}/${model.modelID}`

  // A model's speeds share its variant. Preferences saved before then may name one of its speeds instead.
  const getVariant = (model: ModelKey, options?: { siblingFallback: boolean }) => {
    const base = standard(model)
    const scoped = store.scopedVariant?.[ScopedKey.from(server.scope, base.providerID, base.modelID)]

    if (scoped?.current !== undefined) return scoped.current
    const saved = store.variant?.[variantKey(base)] ?? store.variant?.[variantKey(model)]

    if (saved !== undefined || options?.siblingFallback === false) return saved

    return speeds(base)
      .map((item) => store.variant?.[variantKey({ providerID: item.provider.id, modelID: item.id })])
      .find((value) => value !== undefined)
  }

  const setVariant = (model: ModelKey, value: string | undefined, last?: string) => {
    const base = standard(model)
    const key = ScopedKey.from(server.scope, base.providerID, base.modelID)
    const previous = store.scopedVariant?.[key]

    const entry = {
      current: value ?? "default",
      last: value && value !== "none" ? value : last && last !== "none" ? last : previous?.last,
    }

    if (!store.scopedVariant) {
      setStore("scopedVariant", { [key]: entry })

      return
    }

    setStore("scopedVariant", key, entry)
  }

  return {
    ready: models.ready,
    list,
    /** The models offered as entries: every model but the ones that are another model's speed. */
    listed,
    find,
    standard,
    speed,
    visible,
    resolveSelection,
    setVisibility,
    forget,
    recent: {
      list: recent,
      push,
    },
    favorite: {
      list: favorite,
      toggle: toggleFavorite,
    },
    variant: {
      get: getVariant,
      set: setVariant,
      last: (model: ModelKey) => {
        const base = standard(model)

        return store.scopedVariant?.[ScopedKey.from(server.scope, base.providerID, base.modelID)]?.last
      },
    },
  }
}

export const { use: useModels, provider: ModelsProvider } = createSimpleContext({
  name: "Models",
  gate: false,
  init: (props: { directory?: string } = {}) => {
    return createModelsController(() => props.directory)
  },
})
