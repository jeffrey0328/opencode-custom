# opencode-custom

[English](README-EN.md)

本仓库是基于 [OpenCode](https://github.com/anomalyco/opencode) 的私人定制检出，给本机使用。

**本项目不是 OpenCode 团队开发的，与官方没有任何隶属关系。**

上游代码来自 https://github.com/anomalyco/opencode ，许可为 `MIT`。版权声明和许可全文保留在 `LICENSE`。

## 这个仓库做什么

在官方代码上保留本机需要的改动，主要包括：

- 会话侧栏与对话布局
- 可折叠的模型分组
- 电脑端只走本机更新通道，不走官方更新

改动推到远程 `custom` 的主干 `main`，不推到官方远程。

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

电脑端改动只通过本机更新通道发出。在 Windows x64 上：

```bash
cd packages/desktop
bun run publish:local
```

安装好的电脑端会从本机更新通道自行取到这次构建。不要用官方安装脚本或官方下载页来装这个仓库。

根目录的 `bun run pack` 是给上游 npm 包用的，不是本仓库电脑端的发布方式。

## 分支

| 分支 | 用途 |
| --- | --- |
| `main` | 主干 |
| `opencode/main` | 当前应用的基线分支 |
