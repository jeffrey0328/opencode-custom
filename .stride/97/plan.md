# #97 handoff

Branch: `opencode/remote-sidebar-plus-d1b2e` (already checked out). Do not switch branches.

## Cause (reproduced)

`.conversation-collapse` in `packages/app/src/shell/conversations.css` is a grid with an implicit `auto` column. A long nowrap conversation title widens the column past the sidebar. With a 278px sidebar the project row measured 715px and its `+` button sat at x=706, outside the sidebar. Row time and ellipsis are lost the same way. It affects any computer, local or paired, since the collapse animation landed.

## Change

1. `conversations.css`: give the shared `.conversation-collapse, .conversation-project-row` rule `grid-template-columns: minmax(0, 1fr)`. Nothing else.
2. Add one regression case to `packages/app/e2e/regression/desktop-devices.spec.ts`: switch to the paired computer whose conversation has a long title; the project's "New session" button and the row stay inside the sidebar (`toBeInViewport` is not enough, compare the button's right edge with the sidebar's). Follow `.opencode/skills/app-e2e-tests/SKILL.md`. The case must fail without the CSS change.
3. Bump the version: `bun run bump patch` from the repository root.

Allowed files: the two above, the files `bun run bump` rewrites, and this folder. Do not commit, push, publish or touch the installed app.

## Checks

- `bun run test:e2e -- e2e/regression/desktop-devices.spec.ts` from `packages/app` (set `PLAYWRIGHT_PORT` to a free port; `PLAYWRIGHT_BROWSERS_PATH=D:\BleackBean-Env\playwright`; bun is in `D:\BleackBean-Env\bun\node_modules\bun\bin`).
- `bun run check` and `bun run lint:changed` from the repository root.
