import { Button } from "@opencode/ui/button"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitle } from "@opencode/ui/dialog"
import { TextInput } from "@opencode/ui/text-input"
import { usePlugin } from "@opencode/plugin/gui"
import { createSignal } from "solid-js"
import { keptName, nextNames, type VisitorNames } from "./visitor-names"
import type definition from "./index"

/**
 * Renames one device on this computer, the authorized visitors and the paired computers alike. The field starts with
 * the name the list shows for it, and saving blank restores the device's own name. Nothing here reaches the relay.
 */
export default function VisitorRename(props: {
  id: string
  deviceName: string | undefined
  store: { readonly value: VisitorNames; set(next: VisitorNames): void }
  close: () => void
}) {
  const ctx = usePlugin<typeof definition>()
  const [input, setInput] = createSignal(props.store.value.names[props.id] ?? props.deviceName ?? "")

  const save = () => {
    const name = keptName(input(), props.deviceName)
    const names = nextNames(props.store.value.names, props.id, name)

    props.store.set({ names })
    props.close()
  }

  return (
    <Dialog fit>
      <DialogHeader>
        <DialogTitle>{ctx.t("visitors.rename.title")}</DialogTitle>
      </DialogHeader>
      <DialogBody class="flex flex-col gap-2 px-4 pb-4">
        <TextInput
          aria-label={ctx.t("visitors.rename.label")}
          autofocus
          value={input()}
          onInput={(event) => setInput(event.currentTarget.value)}
          onFocus={(event) => event.currentTarget.select()}
          onKeyDown={(event) => {
            if (event.key === "Enter") save()
          }}
        />
        <p class="text-12-regular text-v2-text-text-muted">{ctx.t("visitors.rename.hint")}</p>
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" onClick={() => props.close()}>
          {ctx.t("visitors.cancel")}
        </Button>
        <Button onClick={save}>{ctx.t("visitors.rename.save")}</Button>
      </DialogFooter>
    </Dialog>
  )
}
