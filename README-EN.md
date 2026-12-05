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

Changes are pushed to trunk `main` on remote `custom`, not to the official remote.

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

Desktop changes ship only through the local update feed. On Windows x64:

```bash
cd packages/desktop
bun run publish:local
```

The installed desktop app picks the build up through that feed. Do not install this repository with the official install script or the official download page.

Root `bun run pack` is for upstream npm packages, not how this repository ships the desktop app.

## Branches

| Branch | Role |
| --- | --- |
| `main` | Trunk |
| `opencode/main` | Base branch for the current agent app |
