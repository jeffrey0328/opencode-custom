# Task store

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
| T9 | Opening a conversation must not reorder projects | 执行档位：高级 | accepted | opencode/task-9-view-activity-982f | `.tasks/T9.md` Checks |
| T10 | Notification menu items get room between entries | 执行档位：纯执行 | accepted | opencode/task-10-notification-room-982f | `.tasks/T10.md` Verify |
| T11 | Host: the draft side region's New tab view, draft session accessor, feature flag | 执行档位：高级 | in progress | opencode/task-11-draft-new-tab-e39b | `.tasks/T11.md` Verify |
| T12 | Browser panel on drafts: session-less local pane | 执行档位：高级 | in review | opencode/task-12-browser-draft-eee3 | `.tasks/T12.md` Verify |
| T13 | Terminal panel on drafts: synthetic pty group | 执行档位：高级 | todo | | `.tasks/T13.md` Verify |
| T14 | Promotion carry-over of the draft's side-region tabs | 执行档位：高级 | todo | | `.tasks/T14.md` Verify |
| T15 | Unpacked desktop run-through of draft parity with video evidence | 执行档位：高级 | todo | | `.tasks/T15.md` Verify |

## Provider management rewrite

Split of the agreed plan (2026-12-06, conversation): add a custom-provider entry point (form only), make providers editable/deletable, turn the model picker into a two-step provider-first flow, and replace the thinking-effort "Default" option with a switch plus levels. Scope: `packages/app` desktop dialog surfaces, `packages/schema` / `packages/core` / `packages/protocol` / `packages/client` for the config write path. The TUI and the mobile drawer are out of scope.

Dependencies: T2 needs T1. T3 is independent; T4 rides on T3's branch area (same files), so it runs after T3 is merged. T5 runs last, after T2–T4 are merged. T6 was split from T5's finding (the unpacked run showed a failure toast when deleting a custom provider that has no key) and fixes T2's delete order.

### Agreed decisions — provider management

- Custom providers are added by a **form only**; no well-known URL entry in the UI.
- Write path: extend `Config.Patch` with `providers: Record<string, NullOr<ConfigProvider.Info>>` (null deletes). No new provider CRUD endpoints.
- Delete semantics (user's words): after delete the provider's models are not selectable and its stored key is cleared; it can be configured again. Implemented as: remove the `providers` entry via config patch + remove its credential connections (reuses the existing disconnect calls).
- API keys never go into the config file; they go through `integration.connect.key` into the credential store.
- Settings page and the shared connect dialog are in scope; catalog/built-in providers keep "disconnect" only.
- Model picker (desktop dialog only): step 1 provider rows, step 2 that provider's models, non-empty search shows flat model results directly. Favorites and Recent sections are removed entirely.
- Thinking effort flyout: no "Default" entry; a thinking switch (on by default) plus concrete levels; models without variants show no effort control.

## Draft side-region parity

Split of the agreed plan (2026-12-10, conversation): the new-conversation (draft) screen's side region gets the same New tab view as a session — launcher rows (review, terminal, open file), the browser address bar and recent pages, recently closed tabs, the "+" button — and all four entries work on a draft. When the first prompt promotes the draft to a session, the open side-region tabs carry over. Scope: `packages/app` host and new-session screen, `packages/plugin/src/gui` SDK (additive), `packages/gui-plugins` browser and terminal, `packages/schema` flag registry. The server, the pty daemon protocol, and the mobile drawer are out of scope.

Dependencies: T12 and T13 need T11. T14 needs T12 and T13. T15 runs last, after T11–T14 are merged.

### Agreed decisions — draft parity

- User's scope words: the draft's New tab view shows at least the session's entries (review, terminal, open file) and the same page, including opening web pages; carried-over tabs survive promotion ("带过去").
- Feature flag `draft_side_region` (schema flag registry, `ui` list) gates the whole parity: off keeps today's fixed draft strip and no browser/terminal on drafts. Plugins read it through `server.data.location.flag(key, location)` (not `server.data.flag`); the host through its data layer. Default (user's choice, 2026-12-10): on in every build, releases included (`ConfigFlag.onEverywhere`); `experimental.draft_side_region: false` or `OPENCODE_FLAGS=-draft_side_region` turns it off.
- SDK additions are additive and documented: `ctx.sessions.draft()` (the routed draft context, undefined elsewhere; `current()` keeps its documented contract) and `Panel.transfer` (promotion/discard hook, defined in T11, called by the host in T11 for discard and T14 for promotion).
- Browser on drafts is a session-less local pane: no server attach RPC, no grant, direct local network egress; local/builtin servers only. Remote-server drafts show no browser entry (the tunnel is session-keyed; a remote draft attach is out of scope).
- Terminal on drafts uses a synthetic pty group `ses_draft_<draft id>`; no daemon or protocol change. Promotion keeps the draft group and the new session lists both groups; explicit cleanup on draft discard and on session deletion.
- Carry-over writes the draft strip into the new session's stored layout after `session.promote` and before `draft.dispose`; rollback must not leak tabs. New tab views themselves do not carry; file tab ids rely on the file panel's existing normalize.
- An auto-opened New tab on an empty draft region must not take the keyboard from the prompt; only a user-requested New tab autofocuses its control.
