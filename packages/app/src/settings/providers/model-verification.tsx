import { Icon } from "@opencode/ui/icon"
import { Loader } from "@opencode/ui/loader"
import { Predicate } from "effect"
import { Show } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"

export type ModelVerificationStatus =
  | "checking"
  | "ok"
  | "authentication"
  | "permission"
  | "not_found"
  | "quota"
  | "rate_limit"
  | "timeout"
  | "connection"
  | "unsupported"
  | "failed"

type DiscoveryReason = Exclude<ModelVerificationStatus, "checking" | "ok" | "not_found" | "unsupported">

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- SDK rejection values are parsed at this boundary
export function modelDiscoveryReason(error: unknown): DiscoveryReason | undefined {
  if (!Predicate.isObjectOrArray(error) || !Predicate.hasProperty(error, "kind") || error.kind !== "model_discovery")
    return

  if (!Predicate.hasProperty(error, "field")) return

  switch (error.field) {
    case "authentication":
    case "permission":
    case "quota":
    case "rate_limit":
    case "timeout":
    case "connection":
    case "failed":
      return error.field
    case "not_found":
    case "unsupported":
      return "failed"
  }
}

export function ModelVerification(props: { status?: ModelVerificationStatus }) {
  const language = useLanguage()

  return (
    <Show when={props.status}>
      {(status) => (
        <span class="model-verification" data-status={status()} role="status">
          <Show when={status() === "checking"}>
            <Loader class="size-4" />
          </Show>
          <Show when={status() === "ok"}>
            <Icon name="circle-check" />
          </Show>
          {language.t(`settings.modelVerification.${status()}`)}
        </span>
      )}
    </Show>
  )
}
