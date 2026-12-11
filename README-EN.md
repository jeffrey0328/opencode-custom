# opencode-custom

[简体中文](README.md)

This repository is a private customized checkout of [OpenCode](https://github.com/anomalyco/opencode) for local use.

**This project is not built by the OpenCode team and is not affiliated with it.**

The upstream source is https://github.com/anomalyco/opencode , licensed under `MIT`. The copyright notice and the full license text are kept in `LICENSE`.

## What this repository is for

It keeps local customizations on top of the upstream code, mainly:

- Conversation sidebar and conversation layout
- Collapsible model groups
- Desktop updates come from a self-hosted update site, not the official updater; GitHub releases keep the installer history

Changes are pushed to trunk `main` on remote `origin` (this repository), not to the official remote.

## Install

Requires `bun`, at least the version in the root `package.json` `packageManager` field.

```bash
bun install
```

Day-to-day development:

```bash
bun run dev
bun run dev:desktop
bun run dev:web
```

`bun run dev:live` tests the TUI against the currently elected background service and live sessions.

## Package

Ship a new Windows x64 version (commit, merge and push first):

```bash
cd packages/desktop
bun run ship --notes-file <release-notes.md>
```

- The version is exactly `version` in `packages/desktop/package.json`, digits only (for example `2.4.6`), and must be higher than the version the update site serves. Bump every package to the same version before shipping.
- `--notes-file` is a hand-written Markdown file that becomes the GitHub release notes. Shipping is refused without it.
- The installer `opencode-<version>.exe` passes an isolated startup check, then is uploaded to the self-hosted update site, which keeps only the newest installer. The app reads `latest.yml` on the site to find updates.
- A `v<version>` release is also created on the [repository releases](https://github.com/jeffrey0328/opencode-custom/releases) with the installer only, as history. It does not carry `latest.yml`.
- The site's server details live in `packages/desktop/script/local.md` (not committed); copy `local.example.md` to fill them in.

For local development, `bun run publish:local` writes the installer and `latest.yml` to `%LOCALAPPDATA%\ai.opencode.desktop\local-updates` with a `-local.<timestamp>` version. It is never shipped.

At startup the app picks its update source in this order: the site URL in `update-feed-url`, then the read-only token in `update-github-token` (reads this repository's private releases), then the local update directory. These files live in `%LOCALAPPDATA%\ai.opencode.desktop`, are kept separate, and are not shipped with the installer.

Root `bun run pack` is for upstream npm packages, not how this repository ships the desktop app.

## Branches

| Branch | Role |
| --- | --- |
| `main` | Trunk |
| `opencode/main` | Base branch for the current agent app |
