import { useIntegrations } from "@/providers/catalog/integrations"
import { useProviderNames } from "@/providers/names"
import { CustomProviderForm } from "./custom-form"

export function PresetProviderForm(props: {
  directory?: string
  providerID: string
  onConnected: (providerID: string) => void
}) {
  const integrations = useIntegrations(() => props.directory)
  const names = useProviderNames()
  const service = () => integrations.list().find((item) => item.id === props.providerID)

  return (
    <CustomProviderForm
      directory={props.directory}
      mode="add"
      providerID={props.providerID}
      presetName={names.label(props.providerID, service()?.name ?? props.providerID)}
      onSaved={props.onConnected}
    />
  )
}
