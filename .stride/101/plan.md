# #101 handoff

Same branch and working tree as #97-#100 (`opencode/remote-sidebar-plus-d1b2e`). Do it after #100. Phone web only (`packages/app/src/phone-hub/`).

## Behaviour

- After a scan or a submitted link the pairing request goes out at once. The "This phone" name sheet is gone.
- The request carries the name the phone can read now: `defaultPhoneName(model, userAgent)`.
- After the computer confirms, the existing sheet that names the computer on this phone stays as it is (确认 / 跳过), and so does renaming a computer later.
- The computer side is unchanged, its 重命名 button included.

## Implementation notes

- `#pair=` links call `pair()` during mount, before `getHighEntropyValues` has answered, so the sheet used to hide that delay. The request must not go out with the generic name when a model is available: wait for that one lookup (settled, success or failure, with a short bound) before sending. Claim the `saving` state synchronously first, so a second scan cannot start another request (State Machines section of `packages/app/AGENTS.md`). The same name is used on retry.
- Remove what the sheet alone needed: the `naming` mode and the `named` field in `machine.ts`, the `phone-self-name` store and `PhoneName`, `namePhone`, `cancelPhoneName`, and the `phoneNames.phone`, `phoneNames.phoneField`, `phoneNames.phoneHint` keys in every locale file that has them.
- Update `machine.test.ts`, `names.test.ts` if needed, and any e2e or component test that answers the removed sheet (search for its English text "This phone" / "Phone name").

## Checks

`bun test src/phone-hub` from `packages/app`, the affected e2e specs, and the repository checks. The #97 version bump covers this too.
