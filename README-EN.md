# opencode-custom

[简体中文](README.md)

This repository is a private customized checkout of [OpenCode](https://github.com/anomalyco/opencode) for local use.

**This project is not built by the OpenCode team and is not affiliated with it.**

The upstream source is https://github.com/anomalyco/opencode , licensed under `MIT`. The copyright notice and the full license text are kept in `LICENSE`.

## What this repository is for

It keeps local customizations on top of the upstream code, mainly:

- Conversation sidebar and conversation layout
- Collapsible model groups
- Desktop updates only through the local update feed, not the official updater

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

Build and verify the Windows x64 installer with an isolated startup check:

```bash
cd packages/desktop
bun run publish:local
```

This writes the installer and `latest.yml` to `%LOCALAPPDATA%\ai.opencode.desktop\local-updates`, where older builds can pick up the migration build. For remote distribution, upload both files to the [private repository releases](https://github.com/jeffrey0328/opencode-custom/releases) and mark the release as the latest regular release.

After installing a remote-capable local-channel build (its version contains `-local.`), place a fine-grained access token with read access to this repository's contents in `%LOCALAPPDATA%\ai.opencode.desktop\update-github-token` on each computer. The updater reads it at startup and uses the local directory when no token is present. The token is kept separate from the installer.

Root `bun run pack` is for upstream npm packages, not how this repository ships the desktop app.

## Branches

| Branch | Role |
| --- | --- |
| `main` | Trunk |
| `opencode/main` | Base branch for the current agent app |
