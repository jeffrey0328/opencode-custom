export * as PromptRejected from "./prompt-rejected.js"

import { Schema } from "effect"

export class PromptRejectedError extends Schema.TaggedError<PromptRejectedError>()("PromptRejectedError", {
  message: Schema.String,
}) {}
