# 黑豆手机网页实时更新（#38）交接单

## 目标（对应三条验收标准）
1. 手机网页在电脑应用不更新的情况下，刷新后能拿到更新站上最新的网页界面（以版本清单为准）。
2. 更新站不可达或离线时，手机网页仍能用随包旧版正常打开与配对，不白屏不报错。
3. 网页包缓存落在数据目录且校验完整性，损坏或半包不会被当作可用版本发给手机。

## 现状（deepseek 链路探查结论，HEAD 589ba879）
- 手机网页 = `packages/app` 同一 SPA 的 relay 模式（`VITE_OPENCODE_SERVER_MODE=relay`，base `/blackbean/`），无独立移动入口。`vite.config.ts:47`、`src/runtime/platform/phone-hub.ts:1`。
- 今天手机网页由**中继主机 nginx 静态供给**：`services/relay/deploy/phone.conf` `location ^~ /blackbean/ { root /opt/oc-relay/www; try_files … /blackbean/index.html; }`。电脑不参与网页供给。
- 电脑随包携带的是 **origin 模式** web 归档（base `/`），嵌在 CLI 二进制里（`packages/cli/script/app-assets.ts` 用 `VITE_OPENCODE_SERVER_MODE=origin` 构建），由 `packages/cli/src/services/web-ui.ts` 在回环根路径供给本地桌面 web UI；**不是** `/blackbean/` 包。
- 中继 API 转发：手机 → nginx `location ^~ /opencode/hub/` → hub（`services/relay/hub.ts` 127.0.0.1:4088）→ 电脑出站 WS（`/hub/connect`）→ `services/relay/device.ts` 回环 fetch sidecar。**只转 `/api/`**：`hub.ts:210` 路由正则 `(\/api\/.*)?`、`device.ts:199` 拒绝非 `/api/`。hub 响应头强制 `cache-control: no-store` + sandbox CSP（`hub.ts:113-120`），网页直供需放开。
- 更新站发布：`packages/desktop/script/publish-site.ts` 只传 installer + `latest.yml` 到 `/var/www/app/opencode`（`app.jeffrey-hub-private.com`）；**无网页构建发布**。配置在 gitignored `script/local.md`（UPDATE_SITE_HOST/KEY/DIR/FEED）。
- 数据目录：`packages/util/src/global.ts` `Global.Service`（data/cache/state，`~/.blackbean`）；缓存子目录自建 + 原子 temp/rename；`Hash.sha256`（`packages/util/src/hash.ts`）、`packages/core/src/util/private-executable.ts` 的 install/校验范式。
- 周期任务范式：`Effect.forkScoped(refresh().pipe(Effect.repeat(Schedule.spaced(ttl)), Effect.ignore))`（`packages/core/src/models-dev.ts:1059`、`workspace.ts:439`）。
- PWA：`packages/app/vite.pwa.ts` generateSW，precache 带 sha256 integrity；`sw.js`/`index.html` no-cache 重校验；新包靠 sw.js 字节变化 + revision 失效。

## 方案（用户已拍板：中继转发到电脑供给）
电脑后台服务从更新站拉最新 relay 网页包→校验→缓存数据目录→经中继供手机；离线/失败回退随包 relay 版；设备离线时中继回退 nginx 静态。

### A. 发布侧（更新站上架网页包＋清单）
- `packages/desktop/script/release-build.ts`：额外以 `VITE_OPENCODE_SERVER_MODE=relay` 构建 `packages/app`，打成网页包（tar/zip 或目录＋逐文件 sha256 清单），带版本号。
- `packages/desktop/script/publish-site.ts`：把网页包＋网页版本清单上传到更新站（与 latest.yml 并列，如 `web/` 子目录）；ship 回读校验。**只留最新一份**：上传新版后清掉旧网页包，不逐版堆积（同 installer 只留最新的做法）。
- 兜底（用户已定：**放服务器上、只留最新、不随包带 relay 版**）：发布时把 relay 网页构建**原地替换**到中继 nginx 静态根 `/opt/oc-relay/www`（先传临时目录再原子切换），只留最新一份作设备离线/电脑无缓存时的兜底，不逐版堆积。安装包不增大。

### B. 电脑侧拉取＋缓存＋供给
- 新增 core 服务（或 CLI server 层）：启动＋周期从更新站拉网页版本清单→比对版本→下载网页包→sha256 校验→原子发布到 `Global.Service.data`（或 cache）子目录；失败/离线保留旧缓存，无缓存用随包 relay 版。范式照 models-dev 周期 + private-executable 校验。
- 供给：CLI server 在 `/blackbean/` 供缓存网页包（扩 `packages/cli/src/services/web-ui.ts` 或新 handler），`index.html`/`sw.js` no-cache、哈希资源 immutable、正确 CSP（非 sandbox）。

### C. 中继转发（网页请求到电脑）
- `services/relay/hub.ts`：路由正则放开网页路径（如 `/hub/d/<id>/blackbean/…`），网页响应保留 content-type/cache-control/etag，去掉 sandbox CSP（SPA 要跑脚本）。
- `services/relay/device.ts`：放行 `/blackbean/` 网页路径回环 fetch（现只 `/api/`）。
- `services/relay/deploy/phone.conf`：`/blackbean/` 改为代理到 hub（设备在线供电脑缓存包），设备离线/失败回退 nginx 静态 `/opt/oc-relay/www`。
- 手机侧 base/配对路径不变（`phone-hub/paths.ts` relayBase 保持 `/opencode/`）。

## 改动文件（预计）
- `packages/desktop/script/{release-build,publish-site,ship}.ts`、`electron-builder.config.ts`（随包 relay 兜底）。
- `packages/core/src/`（新拉取/缓存服务）、`packages/cli/src/services/web-ui.ts`（/blackbean/ 供给）、`packages/cli/src/server-process.ts`。
- `services/relay/{hub,device}.ts`、`services/relay/deploy/phone.conf`。
- 测试：core 拉取/校验单测、cli 供给测试、relay 转发测试。

## 检查（checks.json，执行时落）
- 单测：缓存完整性（损坏/半包拒用）、离线回退随包、版本比对。
- 集成：模拟更新站→电脑拉取→中继供手机→刷新拿新包；断网回退。
- 根检查＋改动包类型检查＋lint。

## 风险与决策
- 中继网页转发需放开响应头/CSP，注意别削弱 API 转发的安全约束（按路径区分）。
- 兜底已定：服务器 nginx 静态只留最新、原地替换，不随包带 relay 版（安装包不增大）。
- 部署涉及中继重启（断在线配对几秒）与 nginx 配置变更，需用户批准。
- 真机验证需用户手机（扫码配对、刷新拿新界面）。