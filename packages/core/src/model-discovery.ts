export * as ModelDiscovery from "./model-discovery.js"

import { Effect, Option, Schema } from "effect"
import { ConfigProvider } from "@opencode/schema/config/provider"
import { ModelsDev } from "./models-dev.js"

export type Input = {
  readonly providerID: string
  readonly baseURL?: string
  readonly apiKey?: string
  readonly protocol?: "openai" | "openai-responses" | "anthropic" | "google"
}

export class Error extends Schema.TaggedError<Error>()("ModelDiscovery.Error", {
  message: Schema.String,
}) {}

const failure = () =>
  new Error({ message: "Model discovery failed. Check the address and credentials, or enter models manually." })
const unsupported = () =>
  new Error({ message: "Model discovery is not supported for this provider. Enter models manually." })
const List = Schema.Struct({ data: Schema.Array(Schema.Unknown) })
const decode = Schema.decodeUnknownOption(List)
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

/** Only the OpenAI-compatible list shape has an existing implementation in this repository. */
export const discover = Effect.fnUntraced(function* (input: Input, saved?: { baseURL: string; apiKey?: string }) {
  if (input.protocol && input.protocol !== "openai" && input.protocol !== "openai-responses")
    return yield* unsupported()
  const baseURL = input.baseURL || saved?.baseURL
  if (!baseURL || !URL.canParse(baseURL)) return yield* failure()
  const url = new URL(baseURL)
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash)
    return yield* failure()
  url.pathname = `${url.pathname.replace(/\/+$/, "")}/models${input.providerID === "openrouter" ? "/user" : ""}`
  const apiKey = input.apiKey ?? (!input.baseURL || input.baseURL === saved?.baseURL ? saved?.apiKey : undefined)
  const result = yield* Effect.tryPromise({
    try: async (signal) => {
      const response = await fetch(url, {
        headers: apiKey ? { authorization: `Bearer ${apiKey}` } : {},
        redirect: "manual",
        signal,
      })
      if (!response.ok) throw new globalThis.Error()
      return response.json() as Promise<unknown>
    },
    catch: failure,
  }).pipe(Effect.timeout("10 seconds"), Effect.mapError(failure))
  const parsed = decode(result)
  if (Option.isNone(parsed)) return yield* failure()
  const seen = new Set<string>()
  return parsed.value.data.flatMap((value) => {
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
      Option.getOrUndefined(number(model.max_model_len))
    const output = Option.getOrUndefined(number(model.output)) ?? Option.getOrUndefined(number(model.max_output_length))
    const input = Option.getOrUndefined(strings(model.input)) ?? Option.getOrUndefined(strings(model.input_modalities))
    const levels =
      Option.getOrUndefined(strings(model.levels)) ??
      Option.getOrUndefined(reasoning(model.reasoning_options))
        ?.find((option) => option.type === "effort")
        ?.values.filter((value): value is string => value !== null)
    return [
      {
        id,
        ...(typeof model.name === "string" && model.name.trim() && safe(model.name) ? { name: model.name } : {}),
        ...(context !== undefined && Number.isSafeInteger(context) ? { context } : {}),
        ...(output !== undefined && Number.isSafeInteger(output) ? { output } : {}),
        ...(input ? { input: input.filter(safe) } : {}),
        ...(levels ? { levels: levels.filter(safe) } : {}),
      },
    ]
  })
})

export const suggest = Effect.fnUntraced(function* (input: { readonly providerID: string; readonly id: string }) {
  const snapshots = yield* ModelsDev.bundledSnapshot(false).pipe(Effect.orDie)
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
})
