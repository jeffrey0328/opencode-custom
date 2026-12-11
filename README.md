# opencode-custom

[English](README-EN.md)

本仓库是基于 [OpenCode](https://github.com/anomalyco/opencode) 的私人定制检出，给本机使用。

**本项目不是 OpenCode 团队开发的，与官方没有任何隶属关系。**

上游代码来自 https://github.com/anomalyco/opencode ，许可为 `MIT`。版权声明和许可全文保留在 `LICENSE`。

## 这个仓库做什么

在官方代码上保留本机需要的改动，主要包括：

- 会话侧栏与对话布局
- 可折叠的模型分组
- 电脑端使用自建更新站更新，不走官方更新；GitHub 发布页保存历史安装包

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

在 Windows x64 上发布新版本（需先提交、合并并推送）：

```bash
cd packages/desktop
bun run ship --notes-file <更新说明.md>
```

- 版本号就是 `packages/desktop/package.json` 的 `version`，只有数字（如 `2.4.6`），必须比更新站现在的版本高；发布前先把所有包升到同一个版本。
- `--notes-file` 是手写的更新说明（Markdown），会成为 GitHub 发布页的说明；没有说明不能发布。
- 构建的安装包 `opencode-<版本>.exe` 先通过隔离启动检查，再上传到自建更新站（站上只保留最新安装包）。应用从更新站的 `latest.yml` 判断是否有新版本。
- 同时在 [本仓库的发布页](https://github.com/jeffrey0328/opencode-custom/releases) 创建 `v<版本>` 发布，只放安装包，用来保存历史版本，不放 `latest.yml`。
- 更新站的服务器信息写在 `packages/desktop/script/local.md`（不提交），可参照 `local.example.md` 填写。

本机开发调试可用 `bun run publish:local`：它把安装包和 `latest.yml` 写入 `%LOCALAPPDATA%\ai.opencode.desktop\local-updates`，版本号带 `-local.<时间戳>`，不上线。

应用启动时按以下顺序选更新源：`update-feed-url` 文件里的更新站地址，其次 `update-github-token` 文件里的只读令牌（读取本仓库私有发布页），最后是本机更新目录。这些文件都在 `%LOCALAPPDATA%\ai.opencode.desktop`，单独保存，不随安装包分发。

根目录的 `bun run pack` 是给上游 npm 包用的，不是本仓库电脑端的发布方式。

## 分支

| 分支 | 用途 |
| --- | --- |
| `main` | 主干 |
| `opencode/main` | 当前应用的基线分支 |
