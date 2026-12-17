import { Button } from "@opencode/ui/button"
import { useDialog } from "@opencode/ui/context/dialog"
import { createSignal, onMount } from "solid-js"
import { ModelFetchDialog } from "./model-fetch-dialog"
import "../settings.css"

const models = Array.from({ length: 23 }, (_, index) => ({
  id: `model-${String(index + 1).padStart(2, "0")}`,
  name: index === 21 ? "نموذج Example 22" : `Example ${String(index + 1).padStart(2, "0")}`,
}))

function Example() {
  const dialog = useDialog()
  const [selected, setSelected] = createSignal<string[]>([])

  const open = () =>
    dialog.show(() => (
      <ModelFetchDialog
        open
        disabled={!selected().length}
        models={models}
        selected={selected()}
        added={(id) => id === "model-01"}
        toggle={(id) =>
          setSelected((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]))
        }
        apply={() => dialog.close()}
      />
    ))

  onMount(open)

  return <Button onClick={open}>Open fetched models</Button>
}

export default { title: "App/Settings/Fetched models", id: "app-settings-fetched-models" }

export const Default = { render: () => <Example /> }
