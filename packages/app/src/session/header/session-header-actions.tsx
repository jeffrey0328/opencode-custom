import { Icon } from "@opencode/ui/icon"
import { IconButton } from "@opencode/ui/icon-button"
import { Tooltip } from "@opencode/ui/tooltip"
import type { Accessor } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"

/**
 * The titlebar's workspace split toggle. It opens the side region on its tool chooser and closes it again; review stays
 * in the region's own tool list and the `review.toggle` command.
 */
export function SessionWorkspaceToggle(props: { opened: Accessor<boolean>; onToggle: () => void }) {
  const language = useLanguage()
  const label = () => language.t("command.workspace.toggle")

  return (
    <Tooltip class="shrink-0" placement="bottom" value={label()}>
      <IconButton
        type="button"
        variant="ghost-muted"
        size="large"
        class="shrink-0"
        onMouseDown={(event) => event.preventDefault()}
        onClick={props.onToggle}
        aria-label={label()}
        aria-pressed={props.opened()}
        aria-controls="review-panel"
        icon={<Icon name="sidebar" />}
      />
    </Tooltip>
  )
}

/**
 * The side region's own close, at the end of its strip. Review has no strip toggle: it opens from the workspace's tool
 * list or the `review.toggle` command, and this cross closes the whole region from inside.
 */
export function SessionWorkspaceClose(props: { onClose: () => void }) {
  const language = useLanguage()
  const label = () => language.t("command.workspace.close")

  return (
    <Tooltip class="shrink-0" placement="bottom" value={label()}>
      <IconButton
        type="button"
        variant="ghost-muted"
        size="large"
        class="shrink-0"
        onMouseDown={(event) => event.preventDefault()}
        onClick={props.onClose}
        aria-label={label()}
        aria-controls="review-panel"
        icon={<Icon name="close" />}
      />
    </Tooltip>
  )
}
