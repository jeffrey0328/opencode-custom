# T9 round 2 — opening a COMPLETED conversation still moves its project to the top

Tier: 执行档位：高级

## Feedback (Jeffrey, 2026-12-09, after round 1)

"除了排序都没问题。排序那个依然会点一个已经完成的会跑到最上面。" — the other three sidebar fixes are accepted and merged; the ordering fix is not accepted yet. Clicking an already-completed conversation still lifts its project to the top of the activity-ordered project lists.

Important context: Jeffrey's installed app receives updates through the fork's GitHub Releases (a read-only token is configured), so at the time of his report he may still have been on a build WITHOUT round 1's fix. Round 2 must therefore (a) prove against the REAL server whether round 1's fix already covers the completed-conversation click, and (b) find and close any remaining trigger. Do not assume the report is a regression of round 1; establish which build behavior he saw by reproducing both.

## Round 1 state (merged? NO — PR #9 still open, branch opencode/task-9-view-activity-982f)

Round 1 changed `packages/core/src/location-lifecycle.ts`: removed `project.activate` on Location instantiation; the durable-event listener excludes `SessionEvent.Viewed` (`activityTypes`). `Project.activate` throttle and `project.updated` publishing unchanged. Its e2e keeper runs against the MOCK server (`projectActivity` flag), which does NOT emulate the real server's activation triggers — that is the verification gap to close now.

## What round 2 must do

1. Work on the existing branch `opencode/task-9-view-activity-982f` (the host switches the checkout to it before you start). Keep PR #9 as the delivery vehicle; add commits there.
2. Reproduce against a REAL server, isolated from Jeffrey's installed app and data: start the bundled/in-process service with a scratch XDG state (pattern: `packages/desktop/script/publish-local.ts` `assertUnpackedOpens`, or an in-process server like round 1's investigation). Seed two projects with completed sessions. Open a completed session through the real HTTP routes the desktop uses (session info, messages, view, location-scoped reads, vcs sync). Watch `project.time_active` / `project.updated` before/after. Determine whether round 1's code already keeps the order, and if not, which call writes `time_active`.
3. If a remaining trigger exists, close it within the same constraints as round 1 (reads are not activity; real session work is; project registration on directory resolution keeps working; no new events; Viewed stays durable). If round 1 already covers it, say so with the reproduction evidence and strengthen the tests instead.
4. Replace the mock-only proof with a regression that fails on the code before the fix and runs against real server behavior:
   - Core unit test: opening/reading a completed session (the real route handlers or the real service layer, not a stubbed bus) does not bump `time_active`; a new prompt does.
   - Keep/extend the app e2e keeper, but make the mock's `projectActivity` emulation match the real server's triggers exactly (derive it from the real code path you verified), so the keeper cannot pass while the real server misbehaves.
5. Checks: `bun test` for the touched core test files from `packages/core`; the app e2e keepers (`home.spec.ts` ordering cases + `tabs.spec.ts` conversation-sidebar cases) in built mode with `PLAYWRIGHT_PORT=4310`; `bun typecheck` in touched packages; `bun run check` from the root before reporting done.

## Constraints (unchanged from round 1)

- Root `AGENTS.md` Session Core rules; `packages/core/AGENTS.md` SQLite rules if SQL changes.
- No new HTTP endpoints; no feature flag (this is a fix); do not make `Viewed` ephemeral.
- Do not restart Jeffrey's app or background service; do not publish to any update feed; no commit/push/DEVLOG by you (the host commits).
- Environment: bun is not on PATH; prepend `D:\Program Files\Clai\bun-runtime` (and `C:\Users\Administrator\AppData\Local\Temp\opencode\bunx-shim` for bunx) in every shell command. `bun run lint:changed` is broken here; use `node_modules\.bin\oxlint.exe` on changed files. `typecheck:e2e` has pre-existing errors; add none.

## Report

Chinese report: what the real-server reproduction showed (with and without round 1's change), the remaining trigger if any, the mechanism chosen, what each new/changed check proves, Verify outputs including pre-fix failures, and anything not done.
