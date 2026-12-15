import { describe, expect } from "bun:test"
import { Effect } from "effect"
import { Model } from "@opencode/core/model"
import { ModelResolver } from "@opencode/core/model-resolver"
import { Plugin } from "@opencode/core/plugin"
import { PluginHost } from "@opencode/core/plugin/host"
import { ModelsDevPlugin } from "@opencode/core/plugin/models-dev"
import { AIHubMixPlugin } from "@opencode/core/plugin/provider/aihubmix"
import { Provider } from "@opencode/core/provider"
import { testEffect } from "../lib/effect"
import { PluginTestLayer } from "./fixture"

const it = testEffect(PluginTestLayer)
const providerID = Provider.ID.make("aihubmix")

describe("AIHubMixPlugin", () => {
  it.effect("declares Claude cache breakpoints and leaves other models alone", () =>
    Effect.gen(function* () {
      const providers = yield* Provider.Service
      const models = yield* Model.Service
      const plugin = yield* Plugin.Service
      const host = yield* PluginHost.make(plugin, "test")
      yield* ModelsDevPlugin.effect(host)
      yield* providers.transform((editor) =>
        editor.update(providerID, (provider) => {
          provider.activation = "enabled"
        }),
      )
      yield* AIHubMixPlugin.effect(host)

      const claude = yield* models.get(providerID, Model.ID.make("claude-sonnet-5-5"))
      expect(claude?.compatibility).toMatchObject({
        cacheFormat: "anthropic",
        maxTokensField: "max_tokens",
        supportsPromptCacheKey: false,
      })
      const runtime = yield* ModelResolver.fromCatalogModel(claude!)
      expect(runtime.route.id).toBe("openai-compatible-chat")
      expect(String(runtime.provider)).toBe("aihubmix")
      expect(runtime.compatibility?.cacheFormat).toBe("anthropic")
      expect(runtime.capabilities?.cache).toMatchObject({ affinity: false })
      const gpt = yield* models.get(providerID, Model.ID.make("gpt-5.4"))
      expect(gpt?.compatibility?.cacheFormat).toBeUndefined()
    }),
  )
})
