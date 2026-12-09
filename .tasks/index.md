# Task store — provider management rewrite

Split of the agreed plan (2026-12-06, conversation): add a custom-provider entry point (form only), make providers editable/deletable, turn the model picker into a two-step provider-first flow, and replace the thinking-effort "Default" option with a switch plus levels. Scope: `packages/app` desktop dialog surfaces, `packages/schema` / `packages/core` / `packages/protocol` / `packages/client` for the config write path. The TUI and the mobile drawer are out of scope.

| id | title | tier | status | branch | check |
| --- | --- | --- | --- | --- | --- |
| T1 | Write custom providers through the config API | 执行档位：高级 | accepted | opencode/task-1-config-providers-a53c | `.tasks/T1.md` Verify |
| T2 | Settings: add / edit / delete custom providers | 执行档位：高级 | accepted | opencode/task-2-custom-provider-ui-adc1 | `.tasks/T2.md` Verify |
| T3 | Model picker: provider-first two-step | 执行档位：高级 | accepted | opencode/task-3-model-picker-44a6 | `.tasks/T3.md` Verify |
| T4 | Thinking effort: switch instead of Default | 执行档位：高级 | accepted | opencode/task-4-thinking-switch-ca2f | `.tasks/T4.md` Verify |
| T5 | Unpacked desktop run-through with video evidence | 执行档位：高级 | accepted | opencode/task-5-unpacked-runthrough-c089 | `.tasks/T5.md` Verify |
| T6 | Delete of a keyless custom provider must not report a failed request | 执行档位：高级 | accepted | opencode/task-6-keyless-delete-9e21 | `packages/app` e2e `settings.spec.ts` custom provider cases |
| T7 | Clear a failed conversation's red dot when it is opened | 执行档位：纯执行 | accepted | opencode/task-7-failed-dot-982f | `.tasks/T7.md` Verify |
| T8 | Collapsed projects keep showing conversations that need you | 执行档位：纯执行 | accepted | opencode/task-8-collapsed-needs-you-982f | `.tasks/T8.md` Verify |
| T9 | Opening a conversation must not reorder projects | 执行档位：高级 | in progress | opencode/task-9-view-activity-982f | `.tasks/T9.md` Checks |
| T10 | Notification menu items get room between entries | 执行档位：纯执行 | accepted | opencode/task-10-notification-room-982f | `.tasks/T10.md` Verify |

Dependencies: T2 needs T1. T3 is independent; T4 rides on T3's branch area (same files), so it runs after T3 is merged. T5 runs last, after T2–T4 are merged. T6 was split from T5's finding (the unpacked run showed a failure toast when deleting a custom provider that has no key) and fixes T2's delete order.

## Agreed decisions (input to all tasks)

- Custom providers are added by a **form only**; no well-known URL entry in the UI.
- Write path: extend `Config.Patch` with `providers: Record<string, NullOr<ConfigProvider.Info>>` (null deletes). No new provider CRUD endpoints.
- Delete semantics (user's words): after delete the provider's models are not selectable and its stored key is cleared; it can be configured again. Implemented as: remove the `providers` entry via config patch + remove its credential connections (reuses the existing disconnect calls).
- API keys never go into the config file; they go through `integration.connect.key` into the credential store.
- Settings page and the shared connect dialog are in scope; catalog/built-in providers keep "disconnect" only.
- Model picker (desktop dialog only): step 1 provider rows, step 2 that provider's models, non-empty search shows flat model results directly. Favorites and Recent sections are removed entirely.
- Thinking effort flyout: no "Default" entry; a thinking switch (on by default) plus concrete levels; models without variants show no effort control.
