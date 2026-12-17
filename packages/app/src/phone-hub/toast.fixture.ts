import { showToast } from "@opencode/ui/toast"

/** Raises the same kind of persistent actionable toast the web updater sends to the app. */
export function offerUpdate() {
  showToast({
    title: "Update ready",
    description: "A new version is ready.",
    persistent: true,
    actions: [{ label: "Reload", variant: "primary", onClick: "dismiss" }],
  })
}
