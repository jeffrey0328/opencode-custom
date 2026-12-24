# #107 handoff

Branch: `opencode/remote-sidebar-plus-d1b2e` (already checked out, stay on it). Read `DESIGN.md` first; follow `packages/app/AGENTS.md`, `packages/gui-plugins/AGENTS.md`.

Desktop conversation layout only (`surface.desktop()` / the plugin's `desktop()`). The web and other layouts must not change.

## Behaviour

- The sidebar's More menu (`shell/conversation-sidebar.tsx` footer) has two entries: 连接手机 (the existing pairing `BuiltinSidebarItem`) and, next to it, 电脑与服务器 (new, app-side, `monitor` icon, present even when pairing is off).
- Each opens a standalone dialog, the way 自定义 does today: the settings surface showing that one page with no settings navigation or search (`customize()` in `settings/shell.tsx` and `settings/navigation.tsx` is the precedent; generalize it, do not copy it). The dialog is titled with the page name.
- 设备与连接 is gone from the desktop settings navigation and from desktop settings search results (search entries that pointed there open the matching standalone dialog, or are removed if they cannot).
- 电脑与服务器 (tab `servers`): the connectable servers and computers list with 添加设备 and 重命名/移除 as today, then authorized computers (visitors with `kind === "desktop"`) with 刷新 and 邀请设备.
- 连接手机 (tab `pairing`): the QR row, 允许手机访问, 保持屏幕常亮, then authorized phones (every visitor whose `kind` is not `"desktop"`, including ones with no kind) with 刷新, rename and revoke; no 邀请设备 button. The More entry still shows the QR code right away, as it does now.
- Everything that today opens the desktop `servers` page keeps working and lands in the right one of the two (pairing commands, `layout.settings("servers")`, deep links).

## Implementation notes

- Pairing registers, on desktop, its own page `pairing` (phone view) and a section on the host page `servers` (computers view). `PairingPage` and `Visitors` take which view they render; one component each, no copies. Keep the phone QR dialog and invite dialog logic as it is.
- New copy: app `en.ts`/`zh.ts` for 电脑与服务器 ("Computers and servers"); pairing `i18n/en.ts`/`zh.ts` for the two list titles and empty states (已授权的手机 / 已授权的电脑). Keep existing English text of existing keys unchanged.
- Page title for the pairing page on desktop is 连接手机.

## Tests and checks

- Update `e2e/regression/settings.spec.ts` (it asserts the old navigation label) and add one case to `e2e/regression/desktop-devices.spec.ts`: More › Computers and servers opens a dialog with no settings navigation that lists the remote computer, and desktop Settings has no Devices and connections entry.
- Update the pairing lab/component tests (`page.lab.tsx`, `component-tests/pairing.spec.ts`) for the two views; one component case already fails on main ("the desktop Devices page orders the visitors…").
- `bun test src/pairing` (gui-plugins), `bun run check`, `bun run lint:changed HEAD^1`, `bun run lint`, and the settings, desktop-devices e2e specs. Known failures on main: 5 cases in `home.spec.ts`/`new-session.spec.ts`.
- No version bump (2.13.1 is not released yet). Do not commit, push, publish or touch the installed app. Do not touch `.worktrees\rec97` or `D:\rec97-tmp`.
