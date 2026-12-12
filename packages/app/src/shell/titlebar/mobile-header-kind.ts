import type { LayoutRoute } from "@/shell/state/layout"

/**
 * Which phone header a route gets: the conversation list shows the device menu, a conversation shows its title with a
 * way back, and every other page keeps only a way back.
 */
export type MobileHeaderKind = "list" | "conversation" | "settings" | "page"

export function mobileHeaderKind(route: Pick<LayoutRoute, "type">): MobileHeaderKind {
  switch (route.type) {
    case "home":
      return "list"
    case "session":
    case "draft":
      return "conversation"
    case "settings":
      return "settings"
    default:
      return "page"
  }
}
