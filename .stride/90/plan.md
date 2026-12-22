# #90 Permission memory for unanalyzable shell commands: plan and blocker

Status: blocked. No code changed. Options below need a decision from the user.

## Current behavior

- `packages/core/src/shell/permissions.ts`, `Result.isFailure` branch: the shell request and the
  `external_directory` request for `"*"` both carry `save: undefined`, so the UI has nothing to
  remember for them ("Allow in this conversation" and "Always allow" are disabled).
- `packages/core/src/permission.ts` `reply`: `always` and `session` store `request.save` and then
  re-evaluate other pending requests; a request with no `save` is never stored.

## What the matcher does (verified by probe, 2026-12-23)

`packages/core/src/util/wildcard.ts` `Wildcard.match`:

- `*` and `?` are always wildcards. There is no escape syntax, so a literal `*` or `?` cannot be
  stored: saving `echo *` matches `echo other` (probe: `true`), and saving `ls ?` matches `ls a`
  (probe: `true`).
- Backslash is rewritten to `/` on both sides, so `echo a\b` also matches `echo a/b` (probe: `true`).
- Matching is case-insensitive for the `shell` action on Windows (`ignoreCase` defaults to
  `platform === "win32"`), so `git status` also matches `GIT STATUS` (probe: `true`).
- A saved pattern ending in ` *` matches with or without the argument (`( .*)?`), which is how
  the existing shell "Allow always" saves `head *`. That is a broader grant than the exact command.

Plain commands without `*`, `?` or `\` match only themselves, apart from the Windows case rule.

## Why it cannot be done as asked

1. Byte-for-byte memory for a command containing `*` or `?` needs an escape or a new matcher
   mode. Any escape character changes how existing rules that contain that character match, so it
   is a stored-rule format change. Not chosen.
2. Byte-for-byte memory also fails for backslash and for Windows case, even without wildcards.
   Fixing those means case-sensitive or backslash-preserving matching for shell rules, which
   changes matching of existing rules. Not chosen.
3. The `external_directory` request for `"*"` is a separate pending request. Saving it would grant
   every directory to every command, so it stays unsaved. A remembered shell command would
   therefore still ask for `external_directory` every time, and that request keeps its disabled
   "Allow in this conversation" and "Always allow" buttons.

## Options for the user

A. Remember only commands with no `*`, `?` or `\`, store the exact text, and keep the Windows
   case-insensitive match (documented as a known widening). Commands with `*`, `?` or `\` keep
   the buttons disabled. The external prompt still repeats each time. No format change.
B. Add an exact-match rule kind (new field on saved rules, additive, existing rows untouched).
   Byte-for-byte for every command, including `*`, `?`, backslash and case. Needs a schema and
   migration decision, and the evaluation path for exact entries.
C. Keep the current behavior and report it. Nothing changes.

Whichever option is chosen, `external_directory` `"*"` stays unsaved.

## Out of scope (reported, not changed)

- `input.once` requests and automation requests: remembering is already suppressed by design
  (`save: input.once ? undefined : request.save`); no change proposed.
- Permission card UI: no change needed for option A or B, because the buttons follow `save`.
  Option C needs no change either.

## Tests (to write once an option is chosen)

Fail on current code first: a saved entry for `echo *` must not allow `echo other`; a one-character
change must not match; a configured `deny` for the command must still win over a saved allow.
