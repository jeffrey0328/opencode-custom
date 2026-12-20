export * as ModelDiscovery from "./model-discovery.js"

import { Effect, Option, Schema } from "effect"
import { ConfigProvider } from "@opencode/schema/config/provider"
import { ModelsDev } from "./models-dev.js"
import { OpenAISubscriptionCatalog } from "./openai-subscription-catalog.js"

export type Input = {
  readonly providerID: string
  readonly baseURL?: string
  readonly apiKey?: string
  readonly protocol?: "openai" | "openai-responses" | "anthropic" | "google"
}

export class Error extends Schema.TaggedError<Error>()("ModelDiscovery.Error", {
  message: Schema.String,
  reason: Schema.Literals([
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
}) {}

const failure = (reason: Error["reason"] = "failed") =>
  new Error({ reason, message: "Model discovery failed. Check the address and credentials, or enter models manually." })
const List = Schema.Struct({ data: Schema.Array(Schema.Unknown) })
const decode = Schema.decodeUnknownOption(List)
const decodeUnpaginated = Schema.decodeUnknownOption(
  Schema.Struct({ ...List.fields, has_more: Schema.optional(Schema.Never), last_id: Schema.optional(Schema.Never) }),
)
const decodeAnthropic = Schema.decodeUnknownOption(
  Schema.Struct({
    data: Schema.Array(Schema.Unknown),
    has_more: Schema.Boolean,
    last_id: Schema.NullOr(Schema.String),
  }),
)
const decodeGoogle = Schema.decodeUnknownOption(
  Schema.Struct({
    models: Schema.Array(
      Schema.Struct({
        name: Schema.NonEmptyString,
        displayName: Schema.optional(Schema.String),
        inputTokenLimit: Schema.optional(Schema.Number),
        outputTokenLimit: Schema.optional(Schema.Number),
        supportedGenerationMethods: Schema.optional(Schema.Array(Schema.String)),
      }),
    ),
    nextPageToken: Schema.optional(Schema.String),
  }),
)
const fields = Schema.Struct({
  id: Schema.NonEmptyString,
  name: Schema.optional(Schema.Unknown),
  context: Schema.optional(Schema.Unknown),
  output: Schema.optional(Schema.Unknown),
  input: Schema.optional(Schema.Unknown),
  levels: Schema.optional(Schema.Unknown),
  context_length: Schema.optional(Schema.Unknown),
  max_model_len: Schema.optional(Schema.Unknown),
  max_output_length: Schema.optional(Schema.Unknown),
  input_modalities: Schema.optional(Schema.Unknown),
  reasoning_options: Schema.optional(Schema.Unknown),
  display_name: Schema.optional(Schema.Unknown),
  max_input_tokens: Schema.optional(Schema.Unknown),
  max_tokens: Schema.optional(Schema.Unknown),
})
const decodeFields = Schema.decodeUnknownOption(fields)
const number = Schema.decodeUnknownOption(Schema.Int.check(Schema.isGreaterThan(0)))
const strings = Schema.decodeUnknownOption(Schema.Array(Schema.String))
const reasoning = Schema.decodeUnknownOption(
  Schema.Array(
    Schema.Struct({
      type: Schema.String,
      values: Schema.Array(Schema.NullOr(Schema.String)),
    }),
  ),
)

export const discoverWithPath = Effect.fnUntraced(function* (
  input: Input,
  saved?: { baseURL: string; apiKey?: string; tokenSharing?: boolean },
) {
  const baseURL = input.baseURL || saved?.baseURL
  if (!baseURL || !URL.canParse(baseURL)) return yield* failure("connection")
  const url = new URL(baseURL)
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash)
    return yield* failure("connection")
  const suffix = `${input.providerID === "openrouter" && input.protocol !== "anthropic" ? "/user" : ""}`
  const basePath = url.pathname.replace(/\/+$/, "")
  // An address with only a host (`https://gateway.example`) often serves its API under `/v1`; try that for
  // discovery too, without changing the saved address used for conversation requests.
  const paths =
    input.protocol === "google"
      ? basePath === ""
        ? ["/v1beta/models", "/models"]
        : /\/v1(?:beta)?$/.test(basePath)
          ? [`${basePath}/models`]
          : [`${basePath}/models`, `${basePath}/v1beta/models`]
      : basePath === ""
        ? ["/models", "/v1/models"]
        : [`${basePath}/models`]
  const apiKey = input.apiKey ?? (!input.baseURL || input.baseURL === saved?.baseURL ? saved?.apiKey : undefined)
  const result = yield* Effect.tryPromise({
    try: async (signal) => {
      const headers: Record<string, string> = {}
      if (input.protocol === "anthropic") {
        headers["anthropic-version"] = "2023-06-01"
        if (apiKey) headers["x-api-key"] = apiKey
      } else if (input.protocol === "google") {
        if (apiKey) headers["x-goog-api-key"] = apiKey
      } else if (apiKey) headers.authorization = `Bearer ${apiKey}`
      const data: unknown[] = []
      const cursors = new Set<string>()
      const attempt = async (path: string) => {
        const target = new URL(baseURL)
        target.pathname = `${path}${suffix}`
        for (let page = 0; page < 100; page++) {
          const response = await fetch(target, { headers, redirect: "manual", signal })
          const body: unknown = await response.json().catch(() => undefined)
          const reason = classify(response.status, body)
          if (reason) throw failure(reason)
          if (input.protocol === "google") {
            const parsed = decodeGoogle(body)
            if (Option.isNone(parsed)) throw failure()
            for (const item of parsed.value.models) {
              if (item.supportedGenerationMethods && !item.supportedGenerationMethods.includes("generateContent"))
                continue
              data.push({
                id: item.name.replace(/^models\//, ""),
                name: item.displayName,
                context: item.inputTokenLimit,
                output: item.outputTokenLimit,
              })
            }
            const next = parsed.value.nextPageToken
            if (!next) return data
            if (cursors.has(next)) throw failure()
            cursors.add(next)
            target.searchParams.set("pageToken", next)
            continue
          }
          if (saved?.tokenSharing) {
            const parsed = Schema.decodeUnknownOption(OpenAISubscriptionCatalog.Listed)(body)
            if (Option.isNone(parsed)) throw failure()
            const models = OpenAISubscriptionCatalog.eligible(parsed.value.models)
            if (!models.length) throw failure()
            return models.map((model) => ({ id: model.slug }))
          }
          if (input.protocol !== "anthropic") {
            const parsed = decode(body)
            if (Option.isNone(parsed)) throw failure()
            return parsed.value.data
          }
          const parsed = decodeAnthropic(body)
          if (Option.isNone(parsed)) {
            // A Messages-compatible gateway can serve a plain model list at the same endpoint.
            const unpaginated = decodeUnpaginated(body)
            if (page === 0 && Option.isSome(unpaginated)) return unpaginated.value.data
            throw failure()
          }
          data.push(...parsed.value.data)
          if (!parsed.value.has_more) return data
          const cursor = parsed.value.last_id
          if (!cursor || cursors.has(cursor)) throw failure()
          cursors.add(cursor)
          target.searchParams.set("after_id", cursor)
        }
        throw failure()
      }
      for (let index = 0; index < paths.length; index++) {
        try {
          return {
            data: await attempt(paths[index]!),
            apiPath:
              basePath === "" &&
              (input.protocol === "openai" || input.protocol === "openai-responses") &&
              paths[index] === "/v1/models"
                ? ("/v1" as const)
                : undefined,
          }
        } catch (error) {
          if (index === paths.length - 1) throw error
        }
      }
      throw failure()
    },
    catch: (error) => (error instanceof Error ? error : failure("connection")),
  }).pipe(Effect.timeoutOption("10 seconds"))
  if (Option.isNone(result)) return yield* failure("timeout")
  const seen = new Set<string>()
  const data = result.value.data.flatMap((value) => {
    const decoded = decodeFields(value)
    if (Option.isNone(decoded)) return []
    const model = decoded.value
    const safe = (value: string) => !apiKey || !value.includes(apiKey)
    const id = model.id.trim()
    if (!id || !safe(model.id) || seen.has(id)) return []
    seen.add(id)
    const context =
      Option.getOrUndefined(number(model.context)) ??
      Option.getOrUndefined(number(model.context_length)) ??
      Option.getOrUndefined(number(model.max_model_len)) ??
      Option.getOrUndefined(number(model.max_input_tokens))
    const output =
      Option.getOrUndefined(number(model.output)) ??
      Option.getOrUndefined(number(model.max_output_length)) ??
      Option.getOrUndefined(number(model.max_tokens))
    const input = Option.getOrUndefined(strings(model.input)) ?? Option.getOrUndefined(strings(model.input_modalities))
    const levels =
      Option.getOrUndefined(strings(model.levels)) ??
      Option.getOrUndefined(reasoning(model.reasoning_options))
        ?.find((option) => option.type === "effort")
        ?.values.filter((value): value is string => value !== null)
    return [
      {
        id,
        ...((name) => (typeof name === "string" && name.trim() && safe(name) ? { name } : {}))(
          model.name ?? model.display_name,
        ),
        ...(context !== undefined && Number.isSafeInteger(context) ? { context } : {}),
        ...(output !== undefined && Number.isSafeInteger(output) ? { output } : {}),
        ...(input ? { input: input.filter(safe) } : {}),
        ...(levels ? { levels: levels.filter(safe) } : {}),
      },
    ]
  })
  return { data, ...(result.value.apiPath ? { apiPath: result.value.apiPath } : {}) }
})

export const discover = (input: Input, saved?: { baseURL: string; apiKey?: string; tokenSharing?: boolean }) =>
  discoverWithPath(input, saved).pipe(Effect.map((result) => result.data))

const VerifyBody = Schema.Struct({
  error: Schema.optional(Schema.Unknown),
  type: Schema.optional(Schema.String),
  status: Schema.optional(Schema.String),
  stop_reason: Schema.optional(Schema.NullOr(Schema.String)),
  choices: Schema.optional(
    Schema.Array(
      Schema.Struct({
        message: Schema.optional(Schema.Struct({ content: Schema.optional(Schema.NullOr(Schema.String)) })),
        finish_reason: Schema.optional(Schema.NullOr(Schema.String)),
      }),
    ),
  ),
  output: Schema.optional(
    Schema.Array(
      Schema.Struct({
        type: Schema.optional(Schema.String),
        content: Schema.optional(
          Schema.Array(Schema.Struct({ type: Schema.optional(Schema.String), text: Schema.optional(Schema.String) })),
        ),
      }),
    ),
  ),
  content: Schema.optional(
    Schema.Array(Schema.Struct({ type: Schema.optional(Schema.String), text: Schema.optional(Schema.String) })),
  ),
  candidates: Schema.optional(
    Schema.Array(
      Schema.Struct({
        content: Schema.optional(
          Schema.Struct({
            parts: Schema.optional(Schema.Array(Schema.Struct({ text: Schema.optional(Schema.String) }))),
          }),
        ),
      }),
    ),
  ),
})
const decodeVerify = Schema.decodeUnknownOption(VerifyBody)
const decodeErrorDetails = Schema.decodeUnknownOption(
  Schema.Array(
    Schema.Struct({
      reason: Schema.optional(Schema.Unknown),
    }),
  ),
)
const ErrorBody = Schema.Struct({
  error: Schema.optional(
    Schema.Struct({
      code: Schema.optional(Schema.Unknown),
      type: Schema.optional(Schema.Unknown),
      status: Schema.optional(Schema.Unknown),
      message: Schema.optional(Schema.Unknown),
      details: Schema.optional(Schema.Unknown),
    }),
  ),
})
const decodeError = Schema.decodeUnknownOption(ErrorBody)

function classify(status: number, data: unknown): Error["reason"] | undefined {
  const error = decodeError(data)
  const details = Option.isSome(error) ? error.value.error : undefined
  if (status >= 200 && status < 300 && !details) return
  const codes = [details?.code, details?.type, details?.status]
  const invalidKeyReason = Option.exists(decodeErrorDetails(details?.details), (items) =>
    items.some((item) => item.reason === "API_KEY_INVALID"),
  )
  const message = typeof details?.message === "string" ? details.message : undefined
  if (
    status === 402 ||
    codes.some(
      (code) =>
        code === 402 || code === "402" || (typeof code === "string" && /quota|billing|insufficient/i.test(code)),
    )
  )
    return "quota"
  if (
    status === 401 ||
    codes.some(
      (code) =>
        code === 401 ||
        code === "401" ||
        code === "authentication_error" ||
        code === "invalid_api_key" ||
        code === "UNAUTHENTICATED" ||
        code === "API_KEY_INVALID",
    ) ||
    invalidKeyReason ||
    (message !== undefined && /api key not valid/i.test(message))
  )
    return "authentication"
  if (
    status === 403 ||
    codes.some((code) => code === 403 || code === "403" || code === "permission_error" || code === "PERMISSION_DENIED")
  )
    return "permission"
  if (
    status === 404 ||
    codes.some((code) => code === 404 || code === "404" || code === "not_found_error" || code === "NOT_FOUND")
  )
    return "not_found"
  if (
    status === 429 ||
    codes.some((code) => code === 429 || code === "429" || code === "rate_limit_error" || code === "RESOURCE_EXHAUSTED")
  )
    return "rate_limit"
  return "failed"
}

export const verify = Effect.fnUntraced(function* (
  input: Input & { readonly id: string },
  saved?: { baseURL: string; apiKey?: string },
) {
  const protocol = input.protocol
  if (!protocol) return { status: "unsupported" as const }
  const baseURL = input.baseURL || saved?.baseURL
  if (!baseURL || !URL.canParse(baseURL)) return { status: "connection" as const }
  const url = new URL(baseURL)
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash)
    return { status: "connection" as const }
  const apiKey = input.apiKey ?? (!input.baseURL || input.baseURL === saved?.baseURL ? saved?.apiKey : undefined)
  const path =
    protocol === "openai"
      ? "/chat/completions"
      : protocol === "openai-responses"
        ? "/responses"
        : protocol === "anthropic"
          ? "/messages"
          : `/models/${encodeURIComponent(input.id)}:generateContent`
  url.pathname = `${url.pathname.replace(/\/+$/, "")}${path}`
  const headers: Record<string, string> = { "content-type": "application/json" }
  if (apiKey) {
    if (protocol === "anthropic") headers["x-api-key"] = apiKey
    else if (protocol === "google") headers["x-goog-api-key"] = apiKey
    else headers.authorization = `Bearer ${apiKey}`
  }
  if (protocol === "anthropic") headers["anthropic-version"] = "2023-06-01"
  const body =
    protocol === "google"
      ? { contents: [{ role: "user", parts: [{ text: "Hi" }] }], generationConfig: { maxOutputTokens: 16 } }
      : protocol === "openai-responses"
        ? { model: input.id, input: "Hi", max_output_tokens: 16 }
        : {
            model: input.id,
            messages: [{ role: "user", content: "Hi" }],
            ...(protocol === "openai" && url.hostname === "api.openai.com"
              ? { max_completion_tokens: 16 }
              : { max_tokens: 16 }),
          }
  const result = yield* Effect.tryPromise({
    try: async (signal) => {
      const response = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        redirect: "manual",
        signal,
      })
      const data: unknown = await response.json().catch(() => undefined)
      const reason = classify(response.status, data)
      if (reason) return { status: reason }
      const parsed = decodeVerify(data)
      if (
        Option.isNone(parsed) ||
        parsed.value.error != null ||
        parsed.value.type === "error" ||
        parsed.value.status === "failed"
      )
        return { status: "failed" as const }
      const value = parsed.value
      const valid =
        protocol === "openai"
          ? // A reasoning model can spend the whole 16-token limit thinking and answer with no text; a reply cut off
            // by that limit still proves the model ran.
            value.choices?.some((choice) => !!choice.message?.content?.trim() || choice.finish_reason === "length")
          : protocol === "openai-responses"
            ? value.output?.some(
                (item) =>
                  item.type === "message" &&
                  item.content?.some((part) => part.type === "output_text" && !!part.text?.trim()),
              )
            : protocol === "anthropic"
              ? value.content?.some((part) => part.type === "text" && !!part.text?.trim()) ||
                value.stop_reason === "max_tokens"
              : value.candidates?.some((candidate) => candidate.content?.parts?.some((part) => !!part.text?.trim()))
      return { status: valid ? ("ok" as const) : ("failed" as const) }
    },
    catch: () => ({ status: "connection" as const }),
  }).pipe(
    Effect.catch((error) => Effect.succeed(error)),
    Effect.timeoutOption("10 seconds"),
  )
  return Option.getOrElse(result, () => ({ status: "timeout" as const }))
})

export const suggest = (
  input: { readonly providerID: string; readonly id: string },
  snapshots: readonly ModelsDev.Snapshot[],
) => {
  const preferred = snapshots.find((snapshot) => snapshot.info.id === input.providerID)
  const model =
    preferred?.models.find((model) => model.id === input.id) ??
    snapshots
      .find((snapshot) => snapshot.models.some((model) => model.id === input.id))
      ?.models.find((model) => model.id === input.id)
  if (!model) return { id: input.id }
  return {
    id: input.id,
    name: model.name,
    ...(model.limit.context > 0 ? { context: model.limit.context } : {}),
    ...(model.limit.output > 0 ? { output: model.limit.output } : {}),
    input: model.capabilities.input,
    levels: model.variants.map((variant) => variant.id),
  } satisfies ConfigProvider.ModelSuggestion
}
