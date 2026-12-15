import { Button } from "@opencode/ui/button"
import { useDialog } from "@opencode/ui/context/dialog"
import { Dialog, DialogBody, DialogHeader, DialogTitleGroup } from "@opencode/ui/dialog"
import { Icon } from "@opencode/ui/icon"
import { TextInput } from "@opencode/ui/text-input"
import type { IntegrationInfo } from "@opencode/client/promise"
import { createMemo, createSignal, For, Show } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { useIntegrations } from "@/providers/catalog/integrations"
import { useProviderNames } from "@/providers/names"
import { connectMethods } from "@/providers/connect/machine"
import { CustomProviderForm } from "./custom-form"
import { PresetProviderForm } from "./preset-form"
import "@/settings/settings.css"

/**
 * The presets a person can add, read from the server's integration list so a provider the catalog gains appears here
 * without a change to this page. Only integrations that accept an API key are listed: the add page fills in a key
 * directly and never starts an interactive sign-in. An account that exists for another method stays out of this list.
 */
export function presetIntegrations(integrations: readonly IntegrationInfo[], query: string) {
  const search = query.trim().toLowerCase()

  return integrations
    .filter((item) => item.metadata?.source !== "mcp")
    .filter((item) => item.id !== "opencode-go" || item.connections.length > 0)
    .filter((item) => connectMethods(item).some((method) => method.type === "key"))
    .filter((item) => !search || `${item.id} ${item.name}`.toLowerCase().includes(search))
    .toSorted((a, b) => a.name.localeCompare(b.name))
}

/** The preset list the provider page shows: every connectable preset, searchable by name. */
export function PresetList(props: {
  integrations: readonly IntegrationInfo[]
  query: string
  onQuery: (value: string) => void
  onConnect: (providerID: string) => void
}) {
  const language = useLanguage()

  const names = useProviderNames()

  const presets = createMemo(() =>
    presetIntegrations(
      props.integrations.map((item) => ({ ...item, name: names.label(item.id, item.name) })),
      props.query,
    ),
  )

  return (
    <>
      <TextInput
        type="search"
        class="!w-full"
        autocomplete="off"
        leadingIcon={<Icon name="magnifying-glass" />}
        placeholder={language.t("dialog.provider.search.placeholder")}
        aria-label={language.t("dialog.provider.search.placeholder")}
        value={props.query}
        onInput={(event) => props.onQuery(event.currentTarget.value)}
      />
      <Show
        when={presets().length}
        fallback={<div class="settings-provider-empty">{language.t("dialog.provider.empty")}</div>}
      >
        <For each={presets()}>
          {(item) => (
            <div class="settings-provider-row">
              <span class="settings-provider-name">
                <bdi dir="auto">{item.name}</bdi>
              </span>
              <Show when={item.connections.length > 0}>
                <span class="text-12-regular text-v2-text-text-muted">
                  {language.plural("dialog.provider.connections.count", item.connections.length, {
                    count: item.connections.length,
                  })}
                </span>
              </Show>
              <Button
                variant="neutral"
                size="normal"
                class="settings-provider-add"
                onClick={() => props.onConnect(item.id)}
              >
                {language.t("settings.providerModels.submit")}
              </Button>
            </div>
          )}
        </For>
      </Show>
    </>
  )
}

/**
 * The add-provider flow the model picker opens: the same presets and the same complete custom form as Settings. Picking
 * a preset shows its API key form in this same dialog; the opener selects the new connection's first model and closes
 * this layer, landing back in the picker with its search and place intact. The custom form cancel and save close the
 * same layer the same way.
 */
export function DialogAddProvider(props: { directory?: string; onConnected: (providerID: string) => void }) {
  const dialog = useDialog()
  const language = useLanguage()
  const integrations = useIntegrations(() => props.directory)
  const [tab, setTab] = createSignal<"preset" | "custom">("preset")
  const [preset, setPreset] = createSignal<string>()
  const [filter, setFilter] = createSignal("")

  const chooseTab = (next: "preset" | "custom") => {
    setTab(next)
    setPreset(undefined)
  }

  return (
    <Dialog size="large" fit class="settings-provider-add-dialog">
      <DialogHeader>
        <DialogTitleGroup title={language.t("settings.providerModels.add")} />
      </DialogHeader>
      <div class="flex gap-1 px-2 pb-2">
        <Button
          variant="ghost-muted"
          size="normal"
          aria-pressed={tab() === "preset"}
          onClick={() => chooseTab("preset")}
        >
          {language.t("settings.providerModels.preset")}
        </Button>
        <Button
          variant="ghost-muted"
          size="normal"
          aria-pressed={tab() === "custom"}
          onClick={() => chooseTab("custom")}
        >
          {language.t("settings.providerModels.custom")}
        </Button>
      </div>
      <Show
        when={tab() === "preset"}
        fallback={
          <CustomProviderForm
            directory={props.directory}
            mode="add"
            onCancel={() => dialog.close()}
            onSaved={() => dialog.close()}
          />
        }
      >
        <Show
          when={preset()}
          keyed
          fallback={
            <DialogBody class="min-h-0 flex-1 overflow-y-auto px-2" data-scrollable>
              <div class="settings-providers flex flex-col">
                <PresetList
                  integrations={integrations.list()}
                  query={filter()}
                  onQuery={setFilter}
                  onConnect={(providerID) => setPreset(providerID)}
                />
              </div>
            </DialogBody>
          }
        >
          {(providerID) => (
            <PresetProviderForm
              directory={props.directory}
              providerID={providerID}
              onConnected={(id) => {
                props.onConnected(id)
                dialog.close()
              }}
            />
          )}
        </Show>
      </Show>
    </Dialog>
  )
}
