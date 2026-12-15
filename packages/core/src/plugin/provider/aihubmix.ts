import { Effect } from "effect"
import { define } from "@opencode/plugin/effect/plugin"

export const AIHubMixPlugin = define({
  id: "opencode.provider.aihubmix",
  effect: Effect.fn(function* (ctx) {
    yield* ctx.model.transform((models) => {
      for (const item of models.list("aihubmix")) {
        // AIHubMix Chat Completions caches Claude only through explicit `cache_control` breakpoints. Claude takes
        // `max_tokens` there and has no use for OpenAI's cache routing key, so both are set for the native route.
        if (!(item.modelID ?? item.id).startsWith("claude-")) continue
        models.update(item.providerID, item.id, (model) => {
          model.compatibility = {
            cacheFormat: "anthropic",
            maxTokensField: "max_tokens",
            supportsPromptCacheKey: false,
            ...model.compatibility,
          }
        })
      }
    })
  }),
})
