# #99 handoff

Same branch and working tree as #97 and #98 (`opencode/remote-sidebar-plus-d1b2e`). Do it after #98. Read `DESIGN.md` first.

## Behaviour

Desktop conversation sidebar. When a computer other than the selected one has conversations waiting, the user sees it:

- Device button (`ConversationDeviceMenu`, `packages/app/src/shell/conversation-device.tsx`): a count pill with the total for all computers except the selected one. Hidden at zero. The collapsed breadcrumb uses the same component and shows it too.
- Device menu rows: each computer other than the selected one shows its own count pill. Hidden at zero.
- The green/yellow connection dot is unchanged and must not be reused for this.

A computer's count equals the number of rows its sidebar group 待确认 (`attention` in `statusGroups`, `conversation-sidebar.tsx`) would show after switching to it: status `approval`, `input`, or `failed` not yet seen; not archived; the same project visibility rule as `entries` in `shell/conversations.ts` (closed projects excluded, no-project conversations included), evaluated against that computer's server key.

## Implementation

Compute it once in `shell/conversations.ts` from `inbox.entries()` (which already covers every server). Move what the sidebar and this count share (the seen-completion rule) there instead of duplicating it. No new request, sync, store or setting. If another server's waiting requests turn out not to be loaded into `inbox.entries()`, stop and report.

## Look

Reuse the existing warning count pill of the sidebar's notification bell (`bg-v2-state-fg-warning`, `text-[10px] leading-3.5`, rounded-full, min-width 3.5), inline, not overlapping the monitor icon: in the button between the name and the chevron, in a menu row at the end before the check mark. The pill never shrinks; the name truncates. Accessible text through `language.plural` with new keys in `en.ts` and `zh.ts` only (e.g. "{{count}} waiting" / "{{count}} 个待确认").

## Test

Extend `packages/app/e2e/regression/desktop-devices.spec.ts` (the existing remote-requests case is a good base): while the local computer is selected and the remote has a pending question, the button and the remote menu row show 1; after switching to the remote, the button shows none; answering/replying clears it.

The #97 version bump covers this too; do not bump again.
