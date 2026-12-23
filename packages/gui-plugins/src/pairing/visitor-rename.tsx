import { Button } from "@opencode/ui/button"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitle } from "@opencode/ui/dialog"
import { TextInput } from "@opencode/ui/text-input"
import { usePlugin } from "@opencode/plugin/gui"
import { createSignal } from "solid-js"
import { keptName, nextNames, type Visitor } from "./visitor-names"
import type definition from "./index"

/**
 * Renames one authorized device on this computer. The field starts with the name the list shows for it, and saving
 * blank restores the device's own name. Nothing here reaches the relay.
 */
export default function VisitorRename(props: { visitor: Visitor; close: () => void }) {
  const ctx = usePlugin<typeof definition>()
  const [input, setInput] = createSignal(ctx.stores.visitorNames.value.names[props.visitor.id] ?? props.visitor.name ?? "")

  const save = () => {
    const name = keptName(input(), props.visitor.name)
    const names = nextNames(ctx.stores.visitorNames.value.names, props.visitor.id, name)

    ctx.stores.visitorNames.set({ names })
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
