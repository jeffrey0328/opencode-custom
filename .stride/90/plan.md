# #90 Permission memory for unanalyzable shell commands

Status: implemented; permission card recorded on the phone web build.

## Background

- An unanalyzed shell command gets two requests: `shell` (resource = the command) and
  `external_directory` (resource `*`). Both had `save: undefined`, so "Allow in this conversation"
  and "Always allow" were disabled.
- The saved-rule matcher (`Wildcard.match`) treats `*` and `?` as wildcards, has no escape, rewrites
  `\` to `/`, and matches shell rules case-insensitively on Windows. A saved pattern cannot mean one
  exact command text.

## Decisions

- A remembered command is its own saved entry: `action = "command_exact"`, `resource = <key>`,
  matched by string equality (`PermissionPolicy.commands`), never by `Wildcard.match`.
- The key names the command, the directory it runs in and its environment (`ShellPermissions.commandKey`):
  `in "<directory>" on "<environment>": "<command>"`. Each part is JSON, so no two commands share a key.
  The same text in another directory or environment asks again.
- Both requests of an unanalyzed command carry the same `exact` key, so one entry covers both.
- A configured deny is checked first and still wins. Managed policy that forbids saving drops `exact`.
  `input.once` drops `exact`, so once-only requests are unchanged.
- Existing rows and rules are untouched. Older builds ignore `command_exact` rows.

## Saved list

- Project entries: `permission.saved.list` / `permission.saved.remove`
  (`packages/server/src/handlers/permission.ts`). Session entries: `SessionPermissionTable`.
- A remembered command reads `in "/project" on "local": "echo x"` in the list. No settings or CLI screen
  renders saved approvals in this repository, so the raw list is what shows.

## Limits

- The environment is the target's environment id. A path on another machine that is reached through
  the same environment id counts as that environment.
- The key stores the directory as the server resolved it, so a symlinked directory and its target are
  different keys.

## Changed

- `packages/core/src/permission/policy.ts`: `commands` policy variant, `commandAction`, scope in `evaluate`/`evaluateAll`.
- `packages/core/src/permission.ts`: saved and session rows split into patterns and command entries; reply stores command entries for "always" and "session".
- `packages/core/src/shell/permissions.ts`: `commandKey`; unanalyzed requests carry `exact`.
- `packages/core/src/push/watcher.ts`, `packages/cli/src/acp/permission.ts`: offer "always" when a request carries `exact`.
- `packages/app/src/session/requests/session-permission-dock.tsx`: buttons enabled when `exact` is set.
- `packages/schema/src/permission.ts`, generated `packages/client/src/promise/generated/types.ts`.
- Tests: `packages/core/test/permission.test.ts`, `environments.test.ts` (producer keys per directory), `tool-shell.test.ts` (captured requests carry the directory).
- Note: the `tool-shell` assertion sits in a test that returns early on Windows; the producer test in `environments.test.ts` is the Windows-runnable guard.

## Recording

- `.stride/90/record-permission-card.ts`: phone web dev build (`packages/app`, port 3000, mocked backend via the e2e harness), 390 x 844, touch, zh.
- Frames `frames/01-start.png` to `04-final.png`; video `permission-card-phone-zh.webm`.
- Pacing: 1.0 s travel to each control, 0.5 s rest before the tap, 1.5 s after, 2.5 s on the opening state, 3.5 s on the final state.
- What the frames show: "Allow in this conversation" and "Always allow" are both enabled and selectable; Confirm is enabled.
- The zh UI shows "Allow in this conversation" in English: the zh catalog has no key for it, which is the
  intended English fallback for new copy. A translation has to land separately.
- Recorded from the dev build, not a production build or the desktop app.
