# 产品侧计算样式取数映射（1286×852）

入口：e2e 桌面夹具 `windows-menu.html`（platform desktop / os windows，VITE_OPENCODE_TEST_FIXTURES=1）。
home/chat/side 状态用 `smoke-project` 的 mock 数据；question/permission 用 `RequestDocks` 的请求数据。
JSON：`prod-styles.json`；截图：`prod-<state>.png`。

## 覆盖率

| 状态 | 第四稿键 | 已取 | 缺键 |
| --- | --- | --- | --- |
| home | 40 | 38 | win, winSvg |
| chat | 32 | 30 | win, winSvg |
| side-chooser | 51 | 49 | win, winSvg |
| side-files | 50 | 48 | win, winSvg |
| overlay | 19 | 19 | 无 |
| settings | 49 | 47 | win, winSvg |
| picker | 44 | 42 | win, winSvg |
| question | 38 | 36 | win, winSvg |
| permission | 37 | 35 | win, winSvg |

## 映射表

### home

| 第四稿键 | 产品侧选择器 / 说明 |
| --- | --- |
| `aside` | `[data-slot=vertical-tabs-mount]` |
| `search` | `.conversation-search` |
| `searchInput` | `.conversation-search input` |
| `searchKbd` | `.conversation-search kbd` |
| `launch` | `.conversation-action` |
| `launch2` | `.conversation-action (index 1)` |
| `launchIcon` | `.conversation-action svg` |
| `grouphead` | `.conversation-heading` |
| `project` | `.conversation-project` |
| `projectFolder` | `.conversation-project svg` |
| `projectName` | `.conversation-project .truncate, .conversation-project [data-slot=project-name]` |
| `row` | `.conversation-row` |
| `rowTime` | `.conversation-row time` |
| `footMore` | `.conversation-footer > button:first-child` |
| `titlebar` | h1.conversation-caption |
| `caption` | `.conversation-caption-line` |
| `captionTopic` | `.conversation-topic` |
| `win` | 原生 Windows 窗口控件 |
| `winSvg` | 原生 Windows 窗口控件图标 |
| `welcome` | `.desktop-draft` |
| `brand` | `.brand-lockup` |
| `brandIcon` | `.brand-lockup > svg` |
| `brandText` | `.brand-lockup b` |
| `brandSmall` | `.brand-lockup b span` |
| `tag` | `[data-slot=desktop-draft-location]` |
| `projectChoice` | `[data-action=prompt-project]` |
| `compose` | `[data-component="composer"]` |
| `composeEditor` | `[data-component="composer-editor"]` |
| `sendrow` | `[data-slot="composer-toolbar"]` |
| `sendrowLine` | `[data-slot="composer-controls"]` |
| `composeIcon` | `[data-action="composer-attach"]` |
| `composeModel` | `[data-action="composer-model"]` |
| `send` | `[data-action="composer-submit"]` |
| `recent` | `.desktop-recent` |
| `recentTitle` | `.desktop-recent h2` |
| `recentRow` | `.desktop-recent button` |
| `recentIcon` | `.desktop-recent button > svg` |
| `recentName` | `.desktop-recent button bdi:first-of-type` |
| `recentProject` | `.desktop-recent button bdi:nth-of-type(2)` |
| `recentTime` | `.desktop-recent time` |

### chat

| 第四稿键 | 产品侧选择器 / 说明 |
| --- | --- |
| `aside` | `[data-slot=vertical-tabs-mount]` |
| `search` | `.conversation-search` |
| `searchInput` | `.conversation-search input` |
| `searchKbd` | `.conversation-search kbd` |
| `launch` | `.conversation-action` |
| `launch2` | `.conversation-action (index 1)` |
| `launchIcon` | `.conversation-action svg` |
| `grouphead` | `.conversation-heading` |
| `project` | `.conversation-project` |
| `projectFolder` | `.conversation-project svg` |
| `projectName` | `.conversation-project .truncate, .conversation-project [data-slot=project-name]` |
| `row` | `.conversation-row` |
| `rowTime` | `.conversation-row time` |
| `footMore` | `.conversation-footer > button:first-child` |
| `titlebar` | `[data-slot="session-titlebar"]` |
| `caption` | `.session-titlebar .session-header-layout` |
| `captionCrumb` | `[data-slot="session-location-trigger"]` |
| `captionSlash` | `.session-header-separator` |
| `captionTopic` | `.session-titlebar h1` |
| `win` | 原生 Windows 窗口控件 |
| `winSvg` | 原生 Windows 窗口控件图标 |
| `compose` | `[data-component="composer"]` |
| `composeEditor` | `[data-component="composer-editor"]` |
| `sendrow` | `[data-slot="composer-toolbar"]` |
| `sendrowLine` | `[data-slot="composer-controls"]` |
| `composeIcon` | `[data-action="composer-attach"]` |
| `composeModel` | `[data-action="composer-model"]` |
| `send` | `[data-action="composer-submit"]` |
| `chat` | `[data-slot="session-turn-message-content"]` |
| `bubble` | `[data-slot="user-message-text"]` |
| `answer` | `[data-component="text-part"] (index 0（第一条助手文本）)` |
| `rowActive` | `.conversation-row[aria-current=page]` |

### side-chooser

| 第四稿键 | 产品侧选择器 / 说明 |
| --- | --- |
| `aside` | `[data-slot=vertical-tabs-mount]` |
| `search` | `.conversation-search` |
| `searchInput` | `.conversation-search input` |
| `searchKbd` | `.conversation-search kbd` |
| `launch` | `.conversation-action` |
| `launch2` | `.conversation-action (index 1)` |
| `launchIcon` | `.conversation-action svg` |
| `grouphead` | `.conversation-heading` |
| `project` | `.conversation-project` |
| `projectFolder` | `.conversation-project svg` |
| `projectName` | `.conversation-project .truncate, .conversation-project [data-slot=project-name]` |
| `row` | `.conversation-row` |
| `rowTime` | `.conversation-row time` |
| `footMore` | `.conversation-footer > button:first-child` |
| `titlebar` | h1.conversation-caption |
| `caption` | `.conversation-caption-line` |
| `captionTopic` | `.conversation-topic` |
| `win` | 原生 Windows 窗口控件 |
| `winSvg` | 原生 Windows 窗口控件图标 |
| `welcome` | `.desktop-draft` |
| `brand` | `.brand-lockup` |
| `brandIcon` | `.brand-lockup > svg` |
| `brandText` | `.brand-lockup b` |
| `brandSmall` | `.brand-lockup b span` |
| `tag` | `[data-slot=desktop-draft-location]` |
| `projectChoice` | `[data-action=prompt-project]` |
| `compose` | `[data-component="composer"]` |
| `composeEditor` | `[data-component="composer-editor"]` |
| `sendrow` | `[data-slot="composer-toolbar"]` |
| `sendrowLine` | `[data-slot="composer-controls"]` |
| `composeIcon` | `[data-action="composer-attach"]` |
| `composeModel` | `[data-action="composer-model"]` |
| `send` | `[data-action="composer-submit"]` |
| `recent` | `.desktop-recent` |
| `recentTitle` | `.desktop-recent h2` |
| `recentRow` | `.desktop-recent button` |
| `recentIcon` | `.desktop-recent button > svg` |
| `recentName` | `.desktop-recent button bdi:first-of-type` |
| `recentProject` | `.desktop-recent button bdi:nth-of-type(2)` |
| `recentTime` | `.desktop-recent time` |
| `side` | `#review-panel` |
| `panehead` | `.session-review-v2-tabs-bar` |
| `paneheadButton` | `[data-slot=tabs-trigger]` |
| `sheet` | `[data-slot=tabs-trigger-wrapper]` |
| `sheetActive` | `[data-slot=tabs-trigger-wrapper]:has([data-selected])` |
| `sheetTabBar` | `.session-review-v2-tabs-bar` |
| `chooser` | `.workspace-chooser` |
| `chooserButton` | `.workspace-toolbar button[aria-label="Open in independent tab"]` |
| `chooserIcon` | `.workspace-toolbar button[aria-label="Open in independent tab"]` |
| `splitterRight` | `[role=separator][aria-label="Resize workspace"]` |
| `sideToolHead` | `.workspace-toolbar` |

### side-files

| 第四稿键 | 产品侧选择器 / 说明 |
| --- | --- |
| `aside` | `[data-slot=vertical-tabs-mount]` |
| `search` | `.conversation-search` |
| `searchInput` | `.conversation-search input` |
| `searchKbd` | `.conversation-search kbd` |
| `launch` | `.conversation-action` |
| `launch2` | `.conversation-action (index 1)` |
| `launchIcon` | `.conversation-action svg` |
| `grouphead` | `.conversation-heading` |
| `project` | `.conversation-project` |
| `projectFolder` | `.conversation-project svg` |
| `projectName` | `.conversation-project .truncate, .conversation-project [data-slot=project-name]` |
| `row` | `.conversation-row` |
| `rowTime` | `.conversation-row time` |
| `footMore` | `.conversation-footer > button:first-child` |
| `titlebar` | h1.conversation-caption |
| `caption` | `.conversation-caption-line` |
| `captionTopic` | `.conversation-topic` |
| `win` | 原生 Windows 窗口控件 |
| `winSvg` | 原生 Windows 窗口控件图标 |
| `welcome` | `.desktop-draft` |
| `brand` | `.brand-lockup` |
| `brandIcon` | `.brand-lockup > svg` |
| `brandText` | `.brand-lockup b` |
| `brandSmall` | `.brand-lockup b span` |
| `tag` | `[data-slot=desktop-draft-location]` |
| `projectChoice` | `[data-action=prompt-project]` |
| `compose` | `[data-component="composer"]` |
| `composeEditor` | `[data-component="composer-editor"]` |
| `sendrow` | `[data-slot="composer-toolbar"]` |
| `sendrowLine` | `[data-slot="composer-controls"]` |
| `composeIcon` | `[data-action="composer-attach"]` |
| `composeModel` | `[data-action="composer-model"]` |
| `send` | `[data-action="composer-submit"]` |
| `recent` | `.desktop-recent` |
| `recentTitle` | `.desktop-recent h2` |
| `recentRow` | `.desktop-recent button` |
| `recentIcon` | `.desktop-recent button > svg` |
| `recentName` | `.desktop-recent button bdi:first-of-type` |
| `recentProject` | `.desktop-recent button bdi:nth-of-type(2)` |
| `recentTime` | `.desktop-recent time` |
| `side` | `#review-panel` |
| `panehead` | `.session-review-v2-tabs-bar` |
| `paneheadButton` | `[data-slot=tabs-trigger]` |
| `sheet` | `[data-slot=tabs-trigger-wrapper]` |
| `sheetActive` | `[data-slot=tabs-trigger-wrapper]:has([data-selected])` |
| `sheetTabBar` | `.session-review-v2-tabs-bar` |
| `splitterRight` | `[role=separator][aria-label="Resize workspace"]` |
| `sideToolHead` | `.workspace-toolbar` |
| `tree` | `[data-slot=session-review-v2-sidebar]` |
| `document` | `[data-slot=session-review-v2-preview]` |

### overlay

| 第四稿键 | 产品侧选择器 / 说明 |
| --- | --- |
| `aside` | `[data-slot=vertical-tabs-mount]` |
| `search` | `.conversation-search` |
| `searchInput` | `.conversation-search input` |
| `searchKbd` | `.conversation-search kbd` |
| `launch` | `.conversation-action` |
| `launch2` | `.conversation-action (index 1)` |
| `launchIcon` | `.conversation-action svg` |
| `grouphead` | `.conversation-heading` |
| `project` | `.conversation-project` |
| `projectFolder` | `.conversation-project svg` |
| `projectName` | `.conversation-project .truncate, .conversation-project [data-slot=project-name]` |
| `row` | `.conversation-row` |
| `rowTime` | `.conversation-row time` |
| `footMore` | `.conversation-footer > button:first-child` |
| `overlay` | `[data-slot=session-side-panel-presence]` |
| `overlayBody` | `[data-slot="tabs-content"]` |
| `overlayHead` | `.workspace-toolbar[data-independent="true"]` |
| `overlayBack` | `.workspace-back` |
| `overlayTopic` | `.workspace-topic` |

### settings

| 第四稿键 | 产品侧选择器 / 说明 |
| --- | --- |
| `aside` | `[data-slot=vertical-tabs-mount]` |
| `search` | `.conversation-search` |
| `searchInput` | `.conversation-search input` |
| `searchKbd` | `.conversation-search kbd` |
| `launch` | `.conversation-action` |
| `launch2` | `.conversation-action (index 1)` |
| `launchIcon` | `.conversation-action svg` |
| `grouphead` | `.conversation-heading` |
| `project` | `.conversation-project` |
| `projectFolder` | `.conversation-project svg` |
| `projectName` | `.conversation-project .truncate, .conversation-project [data-slot=project-name]` |
| `row` | `.conversation-row` |
| `rowTime` | `.conversation-row time` |
| `footMore` | `.conversation-footer > button:first-child` |
| `titlebar` | h1.conversation-caption |
| `caption` | `.conversation-caption-line` |
| `captionTopic` | `.conversation-topic` |
| `win` | 原生 Windows 窗口控件 |
| `winSvg` | 原生 Windows 窗口控件图标 |
| `welcome` | `.desktop-draft` |
| `brand` | `.brand-lockup` |
| `brandIcon` | `.brand-lockup > svg` |
| `brandText` | `.brand-lockup b` |
| `brandSmall` | `.brand-lockup b span` |
| `tag` | `[data-slot=desktop-draft-location]` |
| `projectChoice` | `[data-action=prompt-project]` |
| `compose` | `[data-component="composer"]` |
| `composeEditor` | `[data-component="composer-editor"]` |
| `sendrow` | `[data-slot="composer-toolbar"]` |
| `sendrowLine` | `[data-slot="composer-controls"]` |
| `composeIcon` | `[data-action="composer-attach"]` |
| `composeModel` | `[data-action="composer-model"]` |
| `send` | `[data-action="composer-submit"]` |
| `recent` | `.desktop-recent` |
| `recentTitle` | `.desktop-recent h2` |
| `recentRow` | `.desktop-recent button` |
| `recentIcon` | `.desktop-recent button > svg` |
| `recentName` | `.desktop-recent button bdi:first-of-type` |
| `recentProject` | `.desktop-recent button bdi:nth-of-type(2)` |
| `recentTime` | `.desktop-recent time` |
| `settingsModal` | `.bean-settings-dialog` |
| `settingsNav` | `.settings-sidebar` |
| `setting` | `.settings-nav-groups [data-slot="tabs-v2-trigger"]` |
| `settingActive` | `.settings-nav-groups [data-slot="tabs-v2-trigger"][data-selected]` |
| `settingsScroll` | `.settings-panel` |
| `settingsH2` | `.bean-settings-header h2` |
| `field` | `[data-component="settings-row"]` |
| `switch` | `[data-component="switch"] [data-slot="switch-control"]` |
| `picker` | `[data-component="select-v2"]` |

### picker

| 第四稿键 | 产品侧选择器 / 说明 |
| --- | --- |
| `aside` | `[data-slot=vertical-tabs-mount]` |
| `search` | `.conversation-search` |
| `searchInput` | `.conversation-search input` |
| `searchKbd` | `.conversation-search kbd` |
| `launch` | `.conversation-action` |
| `launch2` | `.conversation-action (index 1)` |
| `launchIcon` | `.conversation-action svg` |
| `grouphead` | `.conversation-heading` |
| `project` | `.conversation-project` |
| `projectFolder` | `.conversation-project svg` |
| `projectName` | `.conversation-project .truncate, .conversation-project [data-slot=project-name]` |
| `row` | `.conversation-row` |
| `rowTime` | `.conversation-row time` |
| `footMore` | `.conversation-footer > button:first-child` |
| `titlebar` | h1.conversation-caption |
| `caption` | `.conversation-caption-line` |
| `captionTopic` | `.conversation-topic` |
| `win` | 原生 Windows 窗口控件 |
| `winSvg` | 原生 Windows 窗口控件图标 |
| `welcome` | `.desktop-draft` |
| `brand` | `.brand-lockup` |
| `brandIcon` | `.brand-lockup > svg` |
| `brandText` | `.brand-lockup b` |
| `brandSmall` | `.brand-lockup b span` |
| `tag` | `[data-slot=desktop-draft-location]` |
| `projectChoice` | `[data-action=prompt-project]` |
| `compose` | `[data-component="composer"]` |
| `composeEditor` | `[data-component="composer-editor"]` |
| `sendrow` | `[data-slot="composer-toolbar"]` |
| `sendrowLine` | `[data-slot="composer-controls"]` |
| `composeIcon` | `[data-action="composer-attach"]` |
| `composeModel` | `[data-action="composer-model"]` |
| `send` | `[data-action="composer-submit"]` |
| `recent` | `.desktop-recent` |
| `recentTitle` | `.desktop-recent h2` |
| `recentRow` | `.desktop-recent button` |
| `recentIcon` | `.desktop-recent button > svg` |
| `recentName` | `.desktop-recent button bdi:first-of-type` |
| `recentProject` | `.desktop-recent button bdi:nth-of-type(2)` |
| `recentTime` | `.desktop-recent time` |
| `modelPicker` | `[data-component="dialog-v2"] [data-slot="dialog-container"]` |
| `modelSearch` | `.model-dialog [data-slot="search-list-search"]` |
| `providerRow` | `.model-dialog [data-model-picker-view="providers"] [data-slot="search-list-row"]` |
| `addProvider` | `.model-dialog [data-slot="model-dialog-connect"]` |

### question

| 第四稿键 | 产品侧选择器 / 说明 |
| --- | --- |
| `aside` | `[data-slot=vertical-tabs-mount]` |
| `search` | `.conversation-search` |
| `searchInput` | `.conversation-search input` |
| `searchKbd` | `.conversation-search kbd` |
| `launch` | `.conversation-action` |
| `launch2` | `.conversation-action (index 1)` |
| `launchIcon` | `.conversation-action svg` |
| `grouphead` | `.conversation-heading` |
| `project` | `.conversation-project` |
| `projectFolder` | `.conversation-project svg` |
| `projectName` | `.conversation-project .truncate, .conversation-project [data-slot=project-name]` |
| `row` | `.conversation-row` |
| `rowTime` | `.conversation-row time` |
| `footMore` | `.conversation-footer > button:first-child` |
| `titlebar` | `[data-slot="session-titlebar"]` |
| `caption` | `.session-titlebar .session-header-layout` |
| `captionCrumb` | `[data-slot="session-location-trigger"]` |
| `captionSlash` | `.session-header-separator` |
| `captionTopic` | `.session-titlebar h1` |
| `win` | 原生 Windows 窗口控件 |
| `winSvg` | 原生 Windows 窗口控件图标 |
| `compose` | `[data-component="composer"]` |
| `composeEditor` | `[data-component="composer-editor"]` |
| `sendrow` | `[data-slot="composer-toolbar"]` |
| `sendrowLine` | `[data-slot="composer-controls"]` |
| `composeIcon` | `[data-action="composer-attach"]` |
| `composeModel` | `[data-action="composer-model"]` |
| `send` | `[data-action="composer-submit"]` |
| `chat` | `[data-slot="session-turn-message-content"]` |
| `bubble` | `[data-slot="user-message-text"]` |
| `answer` | `[data-component="text-part"] (index 0（第一条助手文本）)` |
| `rowActive` | `.conversation-row[aria-current=page]` |
| `requestCard` | `[data-component="dock-prompt"][data-kind="question"]` |
| `requestCardH3` | `[data-slot="question-text"]` |
| `requestOption` | `[data-slot="windows-question-option"]` |
| `ownAnswerInput` | `[data-slot="windows-question-custom"]` |
| `requestFootDark` | `[data-slot="windows-question-advance"]` |
| `requestHeadIco` | `[data-slot="question-header-top"] button` |

### permission

| 第四稿键 | 产品侧选择器 / 说明 |
| --- | --- |
| `aside` | `[data-slot=vertical-tabs-mount]` |
| `search` | `.conversation-search` |
| `searchInput` | `.conversation-search input` |
| `searchKbd` | `.conversation-search kbd` |
| `launch` | `.conversation-action` |
| `launch2` | `.conversation-action (index 1)` |
| `launchIcon` | `.conversation-action svg` |
| `grouphead` | `.conversation-heading` |
| `project` | `.conversation-project` |
| `projectFolder` | `.conversation-project svg` |
| `projectName` | `.conversation-project .truncate, .conversation-project [data-slot=project-name]` |
| `row` | `.conversation-row` |
| `rowTime` | `.conversation-row time` |
| `footMore` | `.conversation-footer > button:first-child` |
| `titlebar` | `[data-slot="session-titlebar"]` |
| `caption` | `.session-titlebar .session-header-layout` |
| `captionCrumb` | `[data-slot="session-location-trigger"]` |
| `captionSlash` | `.session-header-separator` |
| `captionTopic` | `.session-titlebar h1` |
| `win` | 原生 Windows 窗口控件 |
| `winSvg` | 原生 Windows 窗口控件图标 |
| `compose` | `[data-component="composer"]` |
| `composeEditor` | `[data-component="composer-editor"]` |
| `sendrow` | `[data-slot="composer-toolbar"]` |
| `sendrowLine` | `[data-slot="composer-controls"]` |
| `composeIcon` | `[data-action="composer-attach"]` |
| `composeModel` | `[data-action="composer-model"]` |
| `send` | `[data-action="composer-submit"]` |
| `chat` | `[data-slot="session-turn-message-content"]` |
| `bubble` | `[data-slot="user-message-text"]` |
| `answer` | `[data-component="text-part"] (index 0（第一条助手文本）)` |
| `rowActive` | `.conversation-row[aria-current=page]` |
| `requestCard` | `[data-component="dock-prompt"][data-kind="permission"]` |
| `requestCardH3` | `[data-slot="permission-new-title"]` |
| `requestOption` | `[data-slot="permission-new-choice"]` |
| `requestFootDark` | `[data-slot="permission-footer"] button` |
| `requestHeadIco` | `[data-slot="permission-new-header"] button` |
