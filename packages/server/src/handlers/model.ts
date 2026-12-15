import { Model } from "@opencode/core/model"
import { ModelDiscovery } from "@opencode/core/model-discovery"
import { ModelsDev } from "@opencode/core/models-dev"
import { Provider } from "@opencode/core/provider"
import { Integration } from "@opencode/core/integration"
import { Config } from "@opencode/core/config"
import { ConfigIntegration } from "@opencode/core/config/integration"
import { Credential } from "@opencode/core/credential"
import { InvalidRequestError } from "@opencode/protocol/errors"
import path from "node:path"
import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { Api } from "../api"
import { response } from "../location"

export const ModelHandler = HttpApiBuilder.group(Api, "server.model", (handlers) =>
  Effect.gen(function* () {
    const credentials = yield* Credential.Service
    return handlers
      .handle(
        "experimental.model.discover",
        Effect.fnUntraced(function* (ctx) {
          const providers = yield* Provider.Service
          const integrations = yield* Integration.Service
          const config = yield* Config.Service
          const provider = yield* providers.get(Provider.ID.make(ctx.payload.providerID))
          const entries = yield* config.entries()
          const directories = entries.flatMap((entry) =>
            entry.type === "directory" && entry.experimental?.global ? [entry.path] : [],
          )
          const global = entries
            .filter((entry) => {
              if (entry.type !== "document" || !entry.path) return false
              if (entry instanceof ConfigIntegration.Document || entry instanceof ConfigIntegration.WellKnownDocument)
                return false
              const parent = path.dirname(entry.path)
              return directories.some((directory) => directory === parent)
            })
            .flatMap((entry) => (entry.type === "document" ? [entry.info.providers?.[ctx.payload.providerID]] : []))
            .filter((item) => item !== undefined)
            .at(-1)
          const catalog = (yield* ModelsDev.bundledSnapshot(false).pipe(Effect.orDie)).find(
            (item) => item.info.id === ctx.payload.providerID,
          )
          const trusted =
            global?.settings?.baseURL ??
            catalog?.info.settings?.baseURL ??
            (ctx.payload.providerID === "openai" ? "https://api.openai.com/v1" : undefined)
          const baseURL = typeof trusted === "string" ? trusted : undefined
          const packageName = (global?.package ?? catalog?.info.package ?? provider?.package)?.replace(/^aisdk:/, "")
          const supported =
            packageName &&
            [
              "@ai-sdk/openai",
              "@ai-sdk/openai-compatible",
              "@opencode/ai/providers/openai",
              "@opencode/ai/providers/openai/chat",
              "@opencode/ai/providers/openai/responses",
              "@opencode/ai/providers/openai-compatible",
              "@opencode/ai/providers/openai-compatible/responses",
              "@opencode/ai/providers/openai-compatible/chat",
              "@opencode/ai/providers/openai-compatible-responses",
              "@opencode/ai/providers/openrouter",
            ].includes(packageName)
          const connection =
            baseURL && (!ctx.payload.baseURL || ctx.payload.baseURL === baseURL)
              ? yield* integrations.connection.active(Integration.ID.make(ctx.payload.providerID))
              : undefined
          const credential = connection?.type === "credential" ? yield* credentials.get(connection.id) : undefined
          const saved = baseURL
            ? {
                baseURL,
                apiKey:
                  credential?.integrationID === ctx.payload.providerID && credential.value.type === "key"
                    ? credential.value.key
                    : undefined,
              }
            : undefined
          if (!ctx.payload.protocol && !supported)
            return yield* new InvalidRequestError({
              message: "Model discovery is not supported for this provider. Enter models manually.",
            })
          return yield* response(
            ModelDiscovery.discover(ctx.payload, saved).pipe(
              Effect.mapError((error) => new InvalidRequestError({ message: error.message })),
            ),
          )
        }),
      )
      .handle(
        "experimental.model.suggest",
        Effect.fnUntraced(function* (ctx) {
          return yield* response(ModelDiscovery.suggest(ctx.payload))
        }),
      )
      .handle(
        "model.list",
        Effect.fnUntraced(function* (ctx) {
          const models = yield* Model.Service
          return yield* response(Model.listed(models, ctx.query.types))
        }),
      )
      .handle(
        "model.default",
        Effect.fnUntraced(function* () {
          const models = yield* Model.Service
          return yield* response(Model.listedDefault(models))
        }),
      )
  }),
)
