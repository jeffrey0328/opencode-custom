# opencode-custom

[English](README-EN.md)

本仓库是基于 [OpenCode](https://github.com/anomalyco/opencode) 的私人定制检出，给本机使用。

**本项目不是 OpenCode 团队开发的，与官方没有任何隶属关系。**

上游代码来自 https://github.com/anomalyco/opencode ，许可为 `MIT`。版权声明和许可全文保留在 `LICENSE`。

## 这个仓库做什么

在官方代码上保留本机需要的改动，主要包括：

- 会话侧栏与对话布局
- 可折叠的模型分组
- 电脑端使用本仓库的私有发布页，可通过本机更新目录迁移，不走官方更新

改动推到本仓库远程 `origin` 的主干 `main`，不推到官方远程。

## 安装

需要 `bun`，版本不低于根目录 `package.json` 里 `packageManager` 写的版本。

```bash
bun install
```

日常开发：

```bash
bun run dev
bun run dev:desktop
bun run dev:web
```

`bun run dev:live` 用当前选出的后台服务和现有会话测终端界面。

## 打包

在 Windows x64 上构建安装包并通过隔离启动检查：

```bash
cd packages/desktop
bun run publish:local
```

该命令把安装包和 `latest.yml` 写入 `%LOCALAPPDATA%\ai.opencode.desktop\local-updates`。旧版可从这里安装过渡版。远程发布时，把这两个文件一起上传到 [本仓库的发布页](https://github.com/jeffrey0328/opencode-custom/releases)，并将该发布标为最新正式发布。

装上支持远程更新的本地通道版（版本号带 `-local.`）后，在每台电脑的 `%LOCALAPPDATA%\ai.opencode.desktop\update-github-token` 放入一个仅授权读取本仓库内容的细粒度访问令牌。更新器在应用启动时读取该文件；没有令牌时继续检查本机更新目录。令牌单独保存，不随安装包分发。

根目录的 `bun run pack` 是给上游 npm 包用的，不是本仓库电脑端的发布方式。

## 分支

| 分支 | 用途 |
| --- | --- |
| `main` | 主干 |
| `opencode/main` | 当前应用的基线分支 |
