export * as OpenAISubscriptionCatalog from "./openai-subscription-catalog.js"

import { Schema } from "effect"

export const baseURL = "https://api.openai.com/v1"
export const tokenSharingMethod = "chatgpt-token-sharing"

export const Listed = Schema.Struct({
  models: Schema.Array(
    Schema.Struct({
      slug: Schema.String,
      visibility: Schema.String,
      supported_in_api: Schema.Boolean,
      service_tiers: Schema.optional(Schema.Array(Schema.Struct({ id: Schema.String }))),
    }),
  ),
})

export const eligible = (models: typeof Listed.Type.models) =>
  models.filter((model) => model.visibility === "list" && model.supported_in_api)
