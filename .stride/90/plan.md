# #90 Permission memory for unanalyzable shell commands

Status: implemented (option B), UI recording outstanding.

## Background

- An unanalyzed shell command gets two requests: `shell` (resource = the command) and
  `external_directory` (resource `*`). Both had `save: undefined`, so "Allow in this conversation"
  and "Always allow" were disabled.
- The saved-rule matcher (`Wildcard.match`) treats `*` and `?` as wildcards, has no escape, rewrites
  `\` to `/`, and matches shell rules case-insensitively on Windows. A saved pattern cannot mean one
  exact command text.

## Decision

- Option B from the earlier note. A remembered command is a distinct saved entry:
  `action = "command_exact"`, `resource = <command text>`. It is matched by string equality in code
  (`PermissionPolicy.commands`), never by `Wildcard.match`.
- Both requests of an unanalyzed command carry `exact: <command text>` (additive field on
  `Permission.Request`, `packages/schema/src/permission.ts`). One remembered entry therefore covers
  both requests of that command, and no other command text.
- The entry is a fallback layer: a configured `deny` (including `external_directory "*"`) is checked
  first and still wins. Managed policy that forbids saving (`saveDenied`) drops `exact`.
- `input.once` drops `exact`, so once-only requests are unchanged.
- Existing rows and rules are untouched. Older builds ignore `command_exact` rows, since no request
  of theirs has that action.

## Known limits

- The scope is the command text only. The working directory is not part of it, so the same text run
  from another directory counts as remembered. Directory access for unanalyzed commands is granted
  to that text, not to the working directory.
- Windows case-insensitivity and `\`/`/` normalization do not apply to these entries; they match
  exactly.

## Where entries show and can be removed

- Stored in `PermissionSaved` (project scope, `permission.saved.list` / `permission.saved.remove`
  in `packages/server/src/handlers/permission.ts`) or `SessionPermissionTable` (session scope).
- Shown as `action: command_exact`, `resource: <command text>`. No settings or CLI list renders
  saved approvals in this repository; the client store `permission` holds the raw list.

## Changed

- `packages/core/src/permission/policy.ts`: `commands` policy variant, `commandAction`, scope in
  `evaluate` and `evaluateAll`.
- `packages/core/src/permission.ts`: `remembered()` split of saved and session rows, `exact` on
  requests, reply stores command entries for "always" and "session", and re-evaluates pending
  requests.
- `packages/core/src/shell/permissions.ts`: unanalyzed requests carry `exact`.
- `packages/core/src/push/watcher.ts`, `packages/cli/src/acp/permission.ts`: offer "always" when a
  request carries `exact`.
- `packages/app/src/session/requests/session-permission-dock.tsx`: buttons enabled when `exact` is set.
- `packages/schema/src/permission.ts` and generated `packages/client/src/promise/generated/types.ts`.
- Tests: `packages/core/test/permission.test.ts` (9 new cases, all failing before the change).

## Outstanding

- The permission card change is a UI change; repository rules require a recording from the isolated
  unpacked desktop app. Not recorded yet.
