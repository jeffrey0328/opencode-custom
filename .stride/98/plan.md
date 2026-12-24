# #98 handoff

Same branch and working tree as #97 (`opencode/remote-sidebar-plus-d1b2e`). Do it after #97.

## Change

The "No project" choice (`session.new.project.none`, Chinese 不使用项目) goes first, above every project, in all three pickers:

1. `packages/app/src/new-session/view.tsx`, the draft's project menu (`Menu.Group` under the group label): move the `selectNone` item above the `For` over projects.
2. Same file, `PhoneDraft`: move the `selectNone` button above the `For`.
3. `packages/app/src/new-session/location/dialog.tsx`, `projectEntries`: the `none` entry goes before the project entries. It keeps its current conditions (not on the "other projects" step, and only when the query matches its label). The dialog opens on its first row, so it now opens on "No project"; that is intended.

No other change in order, styling or copy. No new divider.

## Tests

Update the existing expectations in `packages/app/e2e/regression/new-session.spec.ts` that assert the old order or rely on the dialog's first row being a project (for example the case around line 1541). Extend existing cases; add no new spec file. Run the whole `new-session.spec.ts` and `home.spec.ts`. Check other specs that open the location dialog and press Enter without typing.

## Version

One `bun run bump patch` covers #97 and #98 together; do not bump twice.
