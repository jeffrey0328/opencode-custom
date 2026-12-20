import { Model } from "@opencode/core/model"
import { ModelDiscovery } from "@opencode/core/model-discovery"
import { GoogleEndpoint } from "@opencode/core/google-endpoint"
import { OpenAISubscriptionCatalog } from "@opencode/core/openai-subscription-catalog"
import { ModelsDev } from "@opencode/core/models-dev"
import { Provider } from "@opencode/core/provider"
import { Integration } from "@opencode/core/integration"
import { Config } from "@opencode/core/config"
import { ConfigIntegration } from "@opencode/core/config/integration"
import { Credential } from "@opencode/core/credential"
import { InvalidRequestError } from "@opencode/protocol/errors"
import path from "node:path"
import { Effect, Option } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { Api } from "../api"
import { response } from "../location"

export const ModelHandler = HttpApiBuilder.group(Api, "server.model", (handlers) =>
  Effect.gen(function* () {
    const credentials = yield* Credential.Service
    const modelsDev = yield* ModelsDev.Service
    const resolve = Effect.fnUntraced(function* (
      input: ModelDiscovery.Input & { credentialID?: string; env?: string; id?: string },
    ) {
      const providers = yield* Provider.Service
      const integrations = yield* Integration.Service
      const config = yield* Config.Service
      const provider = yield* providers.get(Provider.ID.make(input.providerID))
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
        .flatMap((entry) => (entry.type === "document" ? [entry.info.providers?.[input.providerID]] : []))
        .filter((item) => item !== undefined)
        .at(-1)
      const catalog = (yield* ModelsDev.bundledSnapshot(false).pipe(Effect.orDie)).find(
        (item) => item.info.id === input.providerID,
      )
      const model = catalog?.models.find((item) => item.id === input.id)
      const integrationID = provider?.integrationID ?? Integration.ID.make(input.providerID)
      const envName = input.apiKey === undefined && input.credentialID === undefined ? input.env?.trim() : undefined
      const connection =
        input.apiKey === undefined && input.credentialID === undefined && input.env === undefined
          ? yield* integrations.connection.active(integrationID)
          : undefined
      const envKey =
        envName !== undefined
          ? envName
            ? process.env[envName]?.trim() || undefined
            : undefined
          : connection?.type === "env"
            ? process.env[connection.name]?.trim() || undefined
            : undefined
      const id =
        input.credentialID !== undefined
          ? Credential.ID.make(input.credentialID)
          : connection?.type === "credential"
            ? connection.id
            : undefined
      const credential = input.apiKey === undefined && id !== undefined ? yield* credentials.get(id) : undefined
      // Only a key credential binds an endpoint of its own; an OAuth connection uses the provider's preset address,
      // the way runtime model resolution resolves one.
      const scoped =
        id !== undefined && credential?.value.type === "key"
          ? Config.credentialBaseURL(entries, input.providerID, id)
          : undefined
      const noRoot = directories.length === 0
      // An OAuth credential carries its bearer in the resolved token: resolving refreshes an expiring token the way
      // runtime model resolution does, and a failed or revoked refresh is an authentication failure.
      const oauthOption =
        credential?.value.type === "oauth" && credential.integrationID === integrationID
          ? yield* integrations.connection
              .resolve({
                type: "credential",
                id: credential.id,
                label: credential.label,
                method: credential.value.type,
              })
              .pipe(Effect.option)
          : undefined
      const resolved =
        credential?.value.type === "oauth"
          ? oauthOption !== undefined && Option.isSome(oauthOption)
            ? oauthOption.value
            : undefined
          : credential?.value
      const tokenSharing =
        input.apiKey === undefined &&
        input.providerID === "openai" &&
        credential?.integrationID === integrationID &&
        credential.value.type === "oauth" &&
        credential.value.methodID === OpenAISubscriptionCatalog.tokenSharingMethod &&
        resolved?.type === "oauth" &&
        resolved.methodID === OpenAISubscriptionCatalog.tokenSharingMethod
      const envBaseURL =
        input.providerID === "google"
          ? process.env.GOOGLE_GEMINI_BASE_URL?.trim() || undefined
          : input.providerID === "openai" && !tokenSharing
            ? process.env.OPENAI_BASE_URL?.trim() || undefined
            : input.providerID === "anthropic"
              ? process.env.ANTHROPIC_BASE_URL?.trim() || undefined
              : undefined
      const trusted =
        (scoped?.type === "scoped"
          ? scoped.baseURL
          : scoped?.type === "unavailable" && !noRoot
            ? undefined
            : (input.id ? global?.models?.[input.id]?.settings?.baseURL : undefined) ?? global?.settings?.baseURL) ??
        (input.providerID === "google" && model?.settings?.baseURL === "https://generativelanguage.googleapis.com/v1beta"
          ? envBaseURL
          : undefined) ??
        model?.settings?.baseURL ??
        envBaseURL ??
        catalog?.info.settings?.baseURL ??
        (input.providerID === "openai"
          ? OpenAISubscriptionCatalog.baseURL
          : input.providerID === "anthropic"
            ? "https://api.anthropic.com/v1"
            : input.providerID === "google"
              ? "https://generativelanguage.googleapis.com/v1beta"
              : undefined)
      const baseURL = typeof trusted === "string" ? trusted : undefined
      const modelID = input.id
      const scopedModel = id && modelID && scoped?.type === "scoped"
        ? entries.flatMap((entry) => entry.type === "document" && entry.path && directories.some((directory) => directory === path.dirname(entry.path!))
            ? [entry.info.experimental?.connection_models?.[id]?.[input.providerID]?.models?.[modelID]]
            : []).filter((value) => value !== undefined).at(-1)
        : undefined
      const configuredModel = scoped?.type === "scoped" ? scopedModel : input.id ? global?.models?.[input.id] : undefined
      const packageName = (configuredModel?.package ?? global?.package ?? model?.package ?? catalog?.info.package ?? provider?.package)?.replace(
        /^aisdk:/,
        "",
      )
      // Provider entrypoint packages name their protocol in the last segment (…/alibaba/chat); the package-name
      // checks below do not cover them.
      const entrypoint = packageName?.startsWith("@opencode/ai/providers/") ? packageName.split("/").at(-1) : undefined
      const protocol =
        input.protocol ??
        (packageName === "@ai-sdk/anthropic" ||
        packageName === "@opencode/ai/providers/anthropic" ||
        packageName === "@opencode/ai/providers/anthropic/messages" ||
        packageName === "@opencode/ai/providers/anthropic-compatible" ||
        input.providerID === "anthropic"
          ? "anthropic"
          : packageName === "@ai-sdk/google" ||
              packageName === "@opencode/ai/providers/google" ||
              input.providerID === "google"
            ? "google"
            : packageName === "@ai-sdk/openai" ||
                packageName === "@opencode/ai/providers/openai" ||
                (packageName?.includes("openai") && packageName.includes("responses"))
              ? "openai-responses"
              : packageName?.includes("openai") ||
                  packageName === "@opencode/ai/providers/openrouter" ||
                  packageName === "@aihubmix/ai-sdk-provider" ||
                  packageName === "@opencode/ai/providers/deepseek" ||
                  packageName === "@opencode/ai/providers/xai"
                ? "openai"
                : entrypoint === "messages"
                  ? "anthropic"
                  : entrypoint === "responses"
                    ? "openai-responses"
                    : entrypoint === "chat"
                      ? "openai"
                      : undefined)
      const boundURL = credential?.value.type === "key" ? credential.value.metadata?.modelBaseURL : undefined
      const endpointMismatch =
        (typeof boundURL === "string" && boundURL !== baseURL) ||
        (tokenSharing &&
          (baseURL !== OpenAISubscriptionCatalog.baseURL ||
            (!!input.baseURL && input.baseURL !== OpenAISubscriptionCatalog.baseURL)))
      const bearer =
        envKey !== undefined
          ? envKey
          : credential?.value.type === "key"
            ? credential.value.key
            : resolved?.type === "oauth"
              ? resolved.access
              : undefined
      const endpointAllowed =
        (!input.baseURL || input.baseURL === baseURL) &&
        (envKey !== undefined ||
          (credential?.integrationID === integrationID && (scoped?.type !== "unavailable" || noRoot)))
      const versioned = input.providerID === "google" && input.id && !endpointMismatch &&
        (endpointAllowed || (input.apiKey !== undefined && (!input.baseURL || input.baseURL === baseURL)))
        ? GoogleEndpoint.versioned(baseURL, packageName, configuredModel?.settings?.googleApiVersion)
        : baseURL
      return {
        protocol,
        endpointMismatch,
        invalidCredential:
          input.apiKey === undefined &&
          (endpointMismatch ||
            (input.env !== undefined && !envKey) ||
            (input.credentialID !== undefined &&
              (!credential ||
                credential.integrationID !== integrationID ||
                (credential.value.type === "oauth" && oauthOption !== undefined && Option.isNone(oauthOption)) ||
                (credential.value.type === "key" &&
                  (!credential.value.key ||
                    (scoped?.type === "unavailable" && !noRoot) ||
                    !baseURL ||
                    (!!input.baseURL && input.baseURL !== baseURL))) ||
                (credential.value.type !== "key" && credential.value.type !== "oauth")))),
        effectiveBaseURL: input.baseURL && input.baseURL !== baseURL ? input.baseURL : typeof versioned === "string" ? versioned : undefined,
        saved: baseURL ? { baseURL: typeof versioned === "string" ? versioned : baseURL, apiKey: endpointAllowed ? bearer : undefined, tokenSharing } : undefined,
      }
    })
    return handlers
      .handle(
        "experimental.model.discover",
        Effect.fnUntraced(function* (ctx) {
          const resolved = yield* resolve(ctx.payload)
          if (resolved.endpointMismatch)
            return yield* new InvalidRequestError({
              message: "The credential endpoint does not match the configured model endpoint.",
              kind: "model_discovery",
              field: "configuration",
            })
          if (resolved.invalidCredential)
            return yield* new InvalidRequestError({
              message: "The selected credential is not available for this provider.",
              kind: "model_discovery",
              field: "authentication",
            })
          if (!resolved.protocol)
            return yield* new InvalidRequestError({
              message: "Model discovery is not supported for this provider. Enter models manually.",
              kind: "model_discovery",
              field: "unsupported",
            })
          const result = yield* response(
            ModelDiscovery.discoverWithPath({ ...ctx.payload, protocol: resolved.protocol }, resolved.saved).pipe(
              Effect.mapError(
                (error) =>
                  new InvalidRequestError({ message: error.message, kind: "model_discovery", field: error.reason }),
              ),
            ),
          )
          return {
            location: result.location,
            data: result.data.data,
            ...(result.data.apiPath ? { apiPath: result.data.apiPath } : {}),
          }
        }),
      )
      .handle(
        "experimental.model.verify",
        Effect.fnUntraced(function* (ctx) {
          const resolved = yield* resolve(ctx.payload)
          if (resolved.endpointMismatch)
            return yield* new InvalidRequestError({
              message: "The credential endpoint does not match the configured model endpoint.",
              kind: "model_discovery",
              field: "configuration",
            })
          if (resolved.invalidCredential) return yield* response(Effect.succeed({ status: "authentication" as const }))
          return yield* response(ModelDiscovery.verify({ ...ctx.payload, baseURL: resolved.effectiveBaseURL, protocol: resolved.protocol }, resolved.saved))
        }),
      )
      .handle(
        "experimental.model.suggest",
        Effect.fnUntraced(function* (ctx) {
          return yield* response(
            modelsDev.get(false).pipe(Effect.map((snapshots) => ModelDiscovery.suggest(ctx.payload, snapshots))),
          )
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
