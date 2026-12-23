import type { SessionMessageInfo } from "@opencode/client/promise"
import { Schema } from "effect"

export const OpenedWebLink = Schema.Struct({ url: Schema.String, openedAt: Schema.Number })

export const OpenedWebLinks = Schema.Record(Schema.String, Schema.Array(OpenedWebLink))

export type OpenedWebLink = Schema.Schema.Type<typeof OpenedWebLink>

export const OPENED_WEB_LIMIT = 50

const URL_PATTERN = /(?:https?|file):\/\/[^\s<>"'`()[\]{}]+/g

const linkCache = new WeakMap<SessionMessageInfo, readonly string[]>()

function extractLinks(text: string) {
  return (text.match(URL_PATTERN) ?? []).map((url) => url.replace(/[.,;:!?]+$/, ""))
}

function messageTexts(message: SessionMessageInfo) {
  if (message.type === "user") return [message.text ?? ""]

  if (message.type === "assistant") return message.content.flatMap((part) => (part.type === "text" ? [part.text] : []))

  return []
}

// Each message is read once; later reads of the same message object reuse its links.
function messageLinks(message: SessionMessageInfo) {
  const cached = linkCache.get(message)

  if (cached) return cached

  const links = messageTexts(message).flatMap(extractLinks)

  linkCache.set(message, links)

  return links
}

/** Links in the loaded messages, newest first, each address once at its newest mention. */
export function conversationWebLinks(messages: readonly SessionMessageInfo[]) {
  const seen = new Set<string>()

  return messages
    .toReversed()
    .flatMap((message) => messageLinks(message).toReversed())
    .filter((url) => {
      if (seen.has(url)) return false

      seen.add(url)

      return true
    })
}

/** Addresses only the computer can reach: this machine, its private network, and files. */
export function isLocalWebAddress(url: string) {
  if (!URL.canParse(url)) return true

  const parsed = new URL(url)

  if (parsed.protocol === "file:") return true

  const host = parsed.hostname

  return (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host === "[::1]" ||
    host === "0.0.0.0" ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^169\.254\./.test(host)
  )
}

/** The opened list with `url` at the front, once, newest first, capped at OPENED_WEB_LIMIT. */
export function recordOpenedWebLink(list: readonly OpenedWebLink[], url: string, openedAt: number) {
  return [{ url, openedAt }, ...list.filter((item) => item.url !== url)].slice(0, OPENED_WEB_LIMIT)
}
