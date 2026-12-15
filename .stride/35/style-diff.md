# 第四稿 vs 实包 计算样式差异

状态：home, chat, settings, picker, question, permission；缺测量：side-chooser, side-files, overlay, picker-models。
差异项：161。

说明：实包数值取自 e2e 桌面夹具（1286×852，Windows platform）当前工作树；第四稿取自 `.stride/28/desktop.html` 的 `#mock` 内同语义元素。颜色允许 2/255 的通道舍入，尺寸允许 0.25–1px；`rect.x/y` 仅在整页布局应重合时比较。

## home

| 元素 | 属性 | 第四稿 | 实包 | 说明 |
| --- | --- | --- | --- | --- |
| `aside` | padding-bottom | `12px` | `10px` | 12px → 10px |
| `searchInput` | rect.width | `162px` | `157px` | 162px → 157px |
| `searchKbd` | rect.width | `28px` | `33px` | 28px → 33px |
| `projectFolder` | display | `flex` | `block` | flex → block |
| `projectName` | rect.width | `26px` | `92px` | 26px → 92px |
| `row` | padding-left | `10px` | `37px` | 10px → 37px |
| `row` | display | `inline-flex` | `flex` | inline-flex → flex |
| `rowTime` | rect.width | `22px` | `68px` | 22px → 68px |
| `footMore` | rect.width | `82px` | `88px` | 82px → 88px |
| `caption` | font-size | `14px` | `13px` | 14px → 13px |
| `caption` | font-weight | `400` | `550` | 400 → 550 |
| `caption` | line-height | `21px` | `24px` | 21px → 24px |
| `caption` | padding-left | `0px` | `23px` | 0px → 23px |
| `caption` | margin-right | `0px` | `198px` | 0px → 198px |
| `caption` | gap | `4px` | `normal` | 4px → normal |
| `caption` | height | `21px` | `63px` | 21px → 63px |
| `caption` | rect.width | `785px` | `810px` | 785px → 810px |
| `caption` | rect.height | `21px` | `63px` | 21px → 63px |
| `welcome` | margin-top | `131px` | `139px` | 131px → 139px |
| `welcome` | margin-bottom | `131px` | `139px` | 131px → 139px |
| `welcome` | height | `527px` | `435px` | 527px → 435px |
| `welcome` | display | `block` | `flex` | block → flex |
| `welcome` | rect.height | `527px` | `435px` | 527px → 435px |
| `brandIcon` | rect.y | `172px` | `218px` | 172px → 218px |
| `brandText` | rect.y | `183px` | `229px` | 183px → 229px |
| `brandSmall` | rect.y | `225px` | `271px` | 225px → 271px |
| `tag` | margin-bottom | `10px` | `0px` | 10px → 0px |
| `tag` | rect.y | `280px` | `326px` | 280px → 326px |
| `projectChoice` | rect.width | `86px` | `152px` | 86px → 152px |
| `composeEditor` | rect.y | `340px` | `386px` | 340px → 386px |
| `sendrow` | gap | `10px` | `normal` | 10px → normal |
| `sendrow` | rect.y | `406px` | `452px` | 406px → 452px |
| `composeIcon` | rect.y | `409px` | `455px` | 409px → 455px |
| `composeModel` | font-weight | `400` | `440` | 400 → 440 |
| `composeModel` | rect.width | `65px` | `177px` | 65px → 177px |
| `composeModel` | rect.x | `490px` | `559px` | 490px → 559px |
| `composeModel` | rect.y | `409px` | `455px` | 409px → 455px |
| `send` | rect.y | `406px` | `452px` | 406px → 452px |
| `recent` | height | `210px` | `118px` | 210px → 118px |
| `recent` | rect.height | `210px` | `118px` | 210px → 118px |
| `recentTitle` | rect.y | `489px` | `535px` | 489px → 535px |
| `recentRow` | rect.y | `515px` | `561px` | 515px → 561px |
| `recentIcon` | rect.y | `529px` | `575px` | 529px → 575px |
| `recentName` | rect.y | `528px` | `574px` | 528px → 574px |
| `recentProject` | rect.y | `529px` | `575px` | 529px → 575px |
| `recentTime` | rect.y | `529px` | `575px` | 529px → 575px |

## chat

| 元素 | 属性 | 第四稿 | 实包 | 说明 |
| --- | --- | --- | --- | --- |
| `aside` | padding-bottom | `12px` | `10px` | 12px → 10px |
| `searchInput` | rect.width | `162px` | `157px` | 162px → 157px |
| `searchKbd` | rect.width | `28px` | `33px` | 28px → 33px |
| `projectFolder` | display | `flex` | `block` | flex → block |
| `projectName` | rect.width | `26px` | `92px` | 26px → 92px |
| `row` | background-color | `rgba(23, 24, 32, 0.04)` | `rgb(232, 233, 235)` | rgba(23, 24, 32, 0.04) → rgb(232, 233, 235) |
| `row` | padding-left | `10px` | `37px` | 10px → 37px |
| `row` | display | `inline-flex` | `flex` | inline-flex → flex |
| `footMore` | rect.width | `82px` | `88px` | 82px → 88px |
| `titlebar` | color | `rgb(32, 33, 35)` | `rgb(0, 0, 0)` | rgb(32, 33, 35) → rgb(0, 0, 0) |
| `titlebar` | font-size | `14px` | `13px` | 14px → 13px |
| `titlebar` | font-weight | `400` | `440` | 400 → 440 |
| `titlebar` | line-height | `21px` | `24px` | 21px → 24px |
| `titlebar` | padding-right | `18px` | `0px` | 18px → 0px |
| `titlebar` | padding-left | `23px` | `0px` | 23px → 0px |
| `titlebar` | gap | `8px` | `0px` | 8px → 0px |
| `titlebar` | rect.width | `1008px` | `791px` | 1008px → 791px |
| `caption` | color | `rgb(32, 33, 35)` | `rgb(0, 0, 0)` | rgb(32, 33, 35) → rgb(0, 0, 0) |
| `caption` | font-size | `14px` | `13px` | 14px → 13px |
| `caption` | font-weight | `400` | `440` | 400 → 440 |
| `caption` | line-height | `21px` | `24px` | 21px → 24px |
| `caption` | gap | `4px` | `0px` | 4px → 0px |
| `caption` | height | `21px` | `28px` | 21px → 28px |
| `caption` | rect.width | `785px` | `110px` | 785px → 110px |
| `caption` | rect.height | `21px` | `28px` | 21px → 28px |
| `captionCrumb` | color | `rgb(86, 87, 92)` | `rgb(92, 92, 92)` | rgb(86, 87, 92) → rgb(92, 92, 92) |
| `captionCrumb` | border-radius | `0px` | `6px` | 0px → 6px |
| `captionCrumb` | font-size | `14px` | `13px` | 14px → 13px |
| `captionCrumb` | font-weight | `400` | `440` | 400 → 440 |
| `captionCrumb` | line-height | `21px` | `16px` | 21px → 16px |
| `captionCrumb` | letter-spacing | `normal` | `-0.04px` | normal → -0.04px |
| `captionCrumb` | padding-right | `8px` | `6px` | 8px → 6px |
| `captionCrumb` | padding-left | `8px` | `6px` | 8px → 6px |
| `captionCrumb` | gap | `normal` | `8px` | normal → 8px |
| `captionCrumb` | height | `21px` | `28px` | 21px → 28px |
| `captionCrumb` | display | `block` | `flex` | block → flex |
| `captionCrumb` | align-items | `normal` | `center` | normal → center |
| `captionCrumb` | rect.width | `44px` | `101px` | 44px → 101px |
| `captionCrumb` | rect.height | `21px` | `28px` | 21px → 28px |
| `captionTopic` | font-weight | `550` | `530` | 550 → 530 |
| `captionTopic` | line-height | `21px` | `16px` | 21px → 16px |
| `captionTopic` | letter-spacing | `normal` | `-0.04px` | normal → -0.04px |
| `captionTopic` | height | `21px` | `28px` | 21px → 28px |
| `captionTopic` | rect.width | `130px` | `421px` | 130px → 421px |
| `captionTopic` | rect.height | `21px` | `28px` | 21px → 28px |
| `compose` | box-shadow | `rgb(229, 229, 231) 0px 0px 0px 1px inset` | `rgb(146, 148, 155) 0px 0px 0px 1px inset, rgba(23, 24, 29, 0.02) 0px 3px 16px 0px` | rgb(229, 229, 231) 0px 0px 0px 1px inset → rgb(146, 148, 155) 0px 0px 0px 1px inset, rgba(23, 24, 29, 0.02) 0px 3px 16px 0px |
| `sendrow` | gap | `10px` | `normal` | 10px → normal |
| `composeModel` | font-weight | `400` | `440` | 400 → 440 |
| `composeModel` | rect.width | `65px` | `177px` | 65px → 177px |
| `composeModel` | rect.x | `490px` | `559px` | 490px → 559px |
| `send` | background-color | `rgb(52, 53, 56)` | `rgb(199, 200, 204)` | rgb(52, 53, 56) → rgb(199, 200, 204) |
| `chat` | color | `rgb(32, 33, 35)` | `rgb(0, 0, 0)` | rgb(32, 33, 35) → rgb(0, 0, 0) |
| `chat` | font-size | `14px` | `13px` | 14px → 13px |
| `chat` | font-weight | `400` | `440` | 400 → 440 |
| `chat` | line-height | `29.76px` | `24px` | 29.76px → 24px |
| `chat` | margin-top | `38px` | `0px` | 38px → 0px |
| `chat` | margin-right | `123px` | `0px` | 123px → 0px |
| `chat` | margin-bottom | `10px` | `0px` | 10px → 0px |
| `chat` | margin-left | `123px` | `0px` | 123px → 0px |
| `chat` | height | `172.062px` | `709px` | 172.062px → 709px |
| `chat` | rect.width | `698px` | `1008px` | 698px → 1008px |
| `chat` | rect.height | `172px` | `709px` | 172px → 709px |
| `chat` | rect.x | `433px` | `278px` | 433px → 278px |
| `chat` | rect.y | `101px` | `0px` | 101px → 0px |
| `bubble` | margin-bottom | `29px` | `0px` | 29px → 0px |
| `bubble` | margin-left | `438px` | `0px` | 438px → 0px |
| `bubble` | height | `53.7656px` | `321.656px` | 53.7656px → 321.656px |
| `bubble` | rect.width | `260px` | `553px` | 260px → 553px |
| `bubble` | rect.height | `54px` | `322px` | 54px → 322px |
| `bubble` | rect.x | `871px` | `566px` | 871px → 566px |
| `bubble` | rect.y | `101px` | `-69px` | 101px → -69px |
| `rowActive` | background-color | `rgba(23, 24, 32, 0.04)` | `rgb(232, 233, 235)` | rgba(23, 24, 32, 0.04) → rgb(232, 233, 235) |
| `rowActive` | padding-left | `10px` | `37px` | 10px → 37px |
| `rowActive` | display | `inline-flex` | `flex` | inline-flex → flex |

## settings

| 元素 | 属性 | 第四稿 | 实包 | 说明 |
| --- | --- | --- | --- | --- |
| `settingsModal` | margin-top | `0px` | `61px` | 0px → 61px |
| `settingsModal` | display | `grid` | `flex` | grid → flex |
| `settingsModal` | align-items | `normal` | `flex-start` | normal → flex-start |
| `settingsScroll` | display | `block` | `flex` | block → flex |
| `settingsH2` | rect.width | `73px` | `609px` | 73px → 609px |
| `picker` | rect.width | `103px` | `96px` | 103px → 96px |
| `picker` | rect.x | `970px` | `977px` | 970px → 977px |

## picker

| 元素 | 属性 | 第四稿 | 实包 | 说明 |
| --- | --- | --- | --- | --- |
| `modelPicker` | color | `rgb(32, 33, 35)` | `rgb(0, 0, 0)` | rgb(32, 33, 35) → rgb(0, 0, 0) |
| `modelPicker` | border-radius | `20px` | `12px` | 20px → 12px |
| `modelPicker` | font-size | `14px` | `13px` | 14px → 13px |
| `modelPicker` | font-weight | `400` | `440` | 400 → 440 |
| `modelPicker` | line-height | `21px` | `24px` | 21px → 24px |
| `modelPicker` | padding-top | `20px` | `0px` | 20px → 0px |
| `modelPicker` | padding-right | `20px` | `0px` | 20px → 0px |
| `modelPicker` | padding-bottom | `20px` | `0px` | 20px → 0px |
| `modelPicker` | padding-left | `20px` | `0px` | 20px → 0px |
| `modelPicker` | margin-top | `0px` | `126px` | 0px → 126px |
| `modelPicker` | height | `344.5px` | `208px` | 344.5px → 208px |
| `modelPicker` | box-shadow | `rgba(0, 0, 0, 0.133) 0px 25px 80px 0px` | `rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0.12) 0px 0px 0px 0.5px, rgba(0, 0, 0, 0.08) 0px 8px 16px 0px, rgba(0, 0, 0, 0.04) 0px 16px 32px 0px` | rgba(0, 0, 0, 0.133) 0px 25px 80px 0px → rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0.12) 0px 0px 0px 0.5px, rgba(0, 0, 0, 0.08) 0px 8px 16px 0px, rgba(0, 0, 0, 0.04) 0px 16px 32px 0px |
| `modelPicker` | display | `block` | `flex` | block → flex |
| `modelPicker` | align-items | `normal` | `flex-start` | normal → flex-start |
| `modelPicker` | rect.width | `518px` | `680px` | 518px → 680px |
| `modelPicker` | rect.height | `345px` | `208px` | 345px → 208px |
| `modelPicker` | rect.x | `384px` | `303px` | 384px → 303px |
| `modelPicker` | rect.y | `254px` | `126px` | 254px → 126px |

## question

| 元素 | 属性 | 第四稿 | 实包 | 说明 |
| --- | --- | --- | --- | --- |
| `requestCard` | margin-right | `123px` | `0px` | 123px → 0px |
| `requestCard` | margin-bottom | `14px` | `0px` | 14px → 0px |
| `requestCard` | margin-left | `123px` | `0px` | 123px → 0px |
| `requestCard` | gap | `normal` | `0px` | normal → 0px |
| `requestCard` | height | `358px` | `308px` | 358px → 308px |
| `requestCard` | display | `block` | `flex` | block → flex |
| `requestCard` | rect.height | `358px` | `308px` | 358px → 308px |
| `ownAnswerInput` | rect.width | `604px` | `617px` | 604px → 617px |
| `requestFootDark` | opacity | `0.48` | `1` | 0.48 → 1 |

## permission

| 元素 | 属性 | 第四稿 | 实包 | 说明 |
| --- | --- | --- | --- | --- |
| `requestCard` | margin-right | `123px` | `0px` | 123px → 0px |
| `requestCard` | margin-bottom | `14px` | `0px` | 14px → 0px |
| `requestCard` | margin-left | `123px` | `0px` | 123px → 0px |
| `requestCard` | height | `360px` | `324px` | 360px → 324px |
| `requestCard` | display | `block` | `flex` | block → flex |
| `requestCard` | rect.height | `360px` | `324px` | 360px → 324px |
| `requestHeadIco` | margin-left | `0px` | `350.641px` | 0px → 350.641px |
