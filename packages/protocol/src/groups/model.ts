import { Model } from "@opencode/schema/model"
import { ConfigProvider } from "@opencode/schema/config/provider"
import { Location } from "@opencode/schema/location"
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, OpenApi } from "effect/http-api"
import { InvalidRequestError, ServiceUnavailableError } from "../errors.js"
import { LocationQuery, locationQueryOpenApi } from "./location.js"

const ListQuery = Schema.Struct({
  ...LocationQuery.fields,
  types: Schema.optional(Schema.ArrayEnsure(Model.Type)).annotate({
    description: "Only list models of these types. Defaults to chat, the only type offered for sessions.",
  }),
})

export const ModelGroup = HttpApiGroup.make("server.model")
  .add(
    HttpApiEndpoint.get("model.list", "/api/model", {
      query: ListQuery,
      success: Location.response(Schema.Array(Model.Info)),
      error: ServiceUnavailableError,
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "model.list",
          summary: "List models",
          description:
            "Retrieve the current snapshot of available models of the requested types, chat by default, ordered by release date within each type. The snapshot may precede initial plugin settlement.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.post("experimental.model.discover", "/api/experimental/model/discover", {
      query: LocationQuery,
      payload: Schema.Struct({
        providerID: Schema.String,
        baseURL: Schema.optional(Schema.String),
        apiKey: Schema.optional(Schema.String),
        credentialID: Schema.optional(Schema.String),
        env: Schema.optional(Schema.String),
        protocol: Schema.optional(Schema.Literals(["openai", "openai-responses", "anthropic", "google"])),
      }),
      success: Schema.Struct({
        ...Location.response(Schema.Array(ConfigProvider.ModelSuggestion)).fields,
        apiPath: Schema.optional(Schema.Literal("/v1")),
      }),
      error: [InvalidRequestError, ServiceUnavailableError],
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "experimental.model.discover",
          summary: "Discover provider models",
          description: "Experimental: may change without compatibility guarantees. Query the provider on demand.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.post("experimental.model.verify", "/api/experimental/model/verify", {
      query: LocationQuery,
      payload: Schema.Struct({
        providerID: Schema.String,
        id: Schema.NonEmptyString,
        baseURL: Schema.optional(Schema.String),
        apiKey: Schema.optional(Schema.String),
        credentialID: Schema.optional(Schema.String),
        env: Schema.optional(Schema.String),
        protocol: Schema.optional(Schema.Literals(["openai", "openai-responses", "anthropic", "google"])),
      }),
      success: Location.response(
        Schema.Struct({
          status: Schema.Literals([
            "ok",
            "authentication",
            "permission",
            "not_found",
            "quota",
            "rate_limit",
            "timeout",
            "connection",
            "unsupported",
            "failed",
          ]),
        }),
      ),
      error: [InvalidRequestError, ServiceUnavailableError],
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "experimental.model.verify",
          summary: "Verify model access",
          description:
            "Experimental: may change without compatibility guarantees. Test a model with a minimal inference request.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.post("experimental.model.suggest", "/api/experimental/model/suggest", {
      query: LocationQuery,
      payload: Schema.Struct({ providerID: Schema.String, id: Schema.NonEmptyString }),
      success: Location.response(ConfigProvider.ModelSuggestion),
      error: ServiceUnavailableError,
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "experimental.model.suggest",
          summary: "Suggest model parameters",
          description: "Experimental: may change without compatibility guarantees. Look up catalog parameters by ID.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.get("model.default", "/api/model/default", {
      query: LocationQuery,
      success: Location.response(Schema.UndefinedOr(Model.Info)),
      error: ServiceUnavailableError,
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "model.default",
          summary: "Get default model",
          description: "Retrieve the model used when a session has no explicit model selection.",
        }),
      ),
  )
  .annotateMerge(
    OpenApi.annotations({
      title: "model",
      description: "Experimental model routes.",
    }),
  )
