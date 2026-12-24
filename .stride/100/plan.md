# #100 handoff

Same branch and working tree as #97-#99 (`opencode/remote-sidebar-plus-d1b2e`). Do it after #99. Follow `packages/gui-plugins/AGENTS.md` and `DESIGN.md`.

## Behaviour

Settings > 设备与连接 > 本机可连接的服务器: a paired computer gets 重命名 next to 移除, styled like the 重命名 button in the visitors list below it. The dialog behaves like renaming a visitor or a computer on the phone:

- The name is stored on this computer only; nothing is sent to the relay or the other computer.
- Blank, or the computer's own name, restores the computer's own name.
- The kept name shows everywhere the computer is named (device button, device menu, settings, Home).
- Removing the computer also forgets its kept name.

## Implementation

- Pairing plugin: a second window store `computerNames` with the `VisitorNames` shape (`stores` in `gui-plugins/src/pairing/index.ts`). In `renderer.tsx`, the `Server` entry's `name` is the kept name, else `device.name`, keyed by device id.
- Reuse `visitor-names.ts` (`keptName`, `nextNames`) and the dialog in `visitor-rename.tsx`: make that dialog serve both (the caller passes the id, the device's own name and the store) rather than copying it. Reuse the existing `visitors.rename*` copy.
- The rename action is built-in only, no public SDK change: in `packages/plugin/src/gui/builtin.ts` add `BuiltinServerEntry` (`ServerEntry` plus optional `rename?(): void`), `BuiltinServer` and the `BuiltinServer` registry token with the public `Server` token's id, with TSDoc like its neighbours. The app host reads servers through it (`app/src/runtime/plugin/servers.tsx`), and `settings/servers/servers.tsx` shows the button when the entry has `rename`.
- Same row, `settings/servers/servers.tsx`: `<Icon name="desktop" />` is not a catalog name and draws a plus. Use `monitor`.

## Test

The paired-computer bridge exists only in the desktop app, so no web e2e can rename one. Add no test that mocks the host; the name rules are already covered by the `visitor-names` tests (say which test file in your report). Run `bun test` for the pairing folder from `packages/gui-plugins`, plus the repository checks. Report anything that cannot be verified without the desktop app.

The #97 version bump covers this too.
