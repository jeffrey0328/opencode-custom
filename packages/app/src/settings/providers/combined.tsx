import type { JSX } from "solid-js"
import { SettingsProviders } from "./providers"

export function SettingsProviderModels(props: { directory?: string; headerAction?: JSX.Element }) {
  return <SettingsProviders directory={props.directory} headerAction={props.headerAction} combined />
}
