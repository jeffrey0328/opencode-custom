"""Extract the fourth draft's computed styles + geometry as the 1:1 baseline.

Scoped to #mock, so the gallery's own header/toolbar cannot be mistaken for the
app's titlebar. Writes .stride/35/proto-styles.json (original kept as
proto-styles.orig.json): per state, per key, the computed values and box.
"""
import json
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
PROPS = [
    "color", "background-color", "border-color", "border-radius", "border-width",
    "font-size", "font-weight", "line-height", "letter-spacing", "font-family",
    "padding-top", "padding-right", "padding-bottom", "padding-left",
    "margin-top", "margin-right", "margin-bottom", "margin-left",
    "gap", "width", "height", "min-height", "box-shadow", "opacity", "display",
    "align-items", "justify-content", "flex-direction",
]

# key -> [selectors...]; the first match in #mock is measured.
BASE = {
    "aside": ["aside"],
    "search": [".search"],
    "searchInput": [".search input"],
    "searchKbd": [".search kbd"],
    "launch": [".launch"],
    "launch2": [".launch", 1],
    "launchIcon": [".launch svg"],
    "grouphead": [".grouphead"],
    "project": [".project"],
    "projectFolder": [".project .folder"],
    "projectName": [".project .clip"],
    "row": [".row"],
    "rowTime": [".row time"],
    "footMore": [".foot button"],
    "footLine": [".foot .line"],
    "titlebar": [".titlebar"],
    "caption": [".titlebar .line.fill"],
    "captionCrumb": [".titlebar .crumb"],
    "captionSlash": [".titlebar .slash"],
    "captionTopic": [".titlebar .topic"],
    "win": [".titlebar .win"],
    "winSvg": [".titlebar .win svg"],
    "welcome": [".message-box.welcome"],
    "brand": [".brand"],
    "brandIcon": [".brand > svg"],
    "brandText": [".brand b"],
    "brandSmall": [".brand small"],
    "tag": [".tag"],
    "projectChoice": [".projectChoice"],
    "compose": [".compose"],
    "composeEditor": [".compose textarea"],
    "sendrow": [".sendrow"],
    "sendrowLine": [".sendrow .line"],
    "composeIcon": [".sendrow .line .ico"],
    "composeModel": [".sendrow .model"],
    "send": [".send"],
    "recent": [".recent"],
    "recentTitle": [".recent h2"],
    "recentRow": [".recent button"],
    "recentIcon": [".recent button > svg"],
    "recentName": [".recent button .clip"],
    "recentProject": [".recent button small"],
    "recentTime": [".recent button time"],
    "chat": [".chat"],
    "bubble": [".bubble"],
    "answer": [".answer"],
    "rowActive": [".row.active"],
    "side": [".side"],
    "panehead": [".side .panehead"],
    "paneheadButton": [".side .panehead button"],
    "sheet": [".side .sideTabBar .sheet"],
    "sheetActive": [".side .sideTabBar .sheet.active"],
    "sheetTabBar": [".side .sideTabBar"],
    "chooser": [".side .workspaceChooser"],
    "chooserButton": [".side .workspaceChooser button"],
    "chooserIcon": [".side .workspaceChooser .ico"],
    "splitterRight": [".splitter[data-edge=right]"],
    "sideToolHead": [".side .sideToolHead"],
    "tree": [".side .tree"],
    "document": [".side .document"],
    "overlay": [".overlay"],
    "overlayBody": [".overlayBody"],
    "overlayHead": [".overlayHead"],
    "overlayBack": [".overlayHead .back"],
    "overlayTopic": [".overlayHead .topic"],
    "settingsModal": [".modal.settingsDialog"],
    "settingsNav": [".settingsNav"],
    "setting": [".settingsNav .setting"],
    "settingActive": [".settingsNav .setting[aria-pressed=true]"],
    "settingsScroll": [".settingsScroll"],
    "settingsH2": [".settingsBody h2"],
    "field": [".settingsBody .field"],
    "switch": [".switch"],
    "picker": [".picker"],
    "modelPicker": [".modelPicker"],
    "modelSearch": [".modelSearch"],
    "providerRow": [".providerRow"],
    "addProvider": ["[data-do=pickerAddProvider]"],
    "modelRow": [".modelRow"],
    "modelName": [".modelName"],
    "modelRowSmall": [".modelRow small"],
    "requestCard": [".requestCard"],
    "requestCardH3": [".requestCard h3"],
    "requestOption": [".requestOption"],
    "ownAnswerInput": [".ownAnswer input"],
    "requestFootDark": [".requestFoot .dark"],
    "requestHeadIco": [".requestHead .ico"],
}

STATES = {
    "home": ([], BASE),
    "chat": (["css:aside .history .row"], BASE),
    "side-chooser": (["tools"], BASE),
    "side-files": (["tools", "pick:files"], BASE),
    "overlay": (["tools", "pick:files", 'css:.side [data-do^="detachSide:"]'], BASE),
    "settings": (["more", "settings"], BASE),
    "picker": (["model"], BASE),
    "picker-models": (["model", "pickProvider:0"], BASE),
    "question": (["css:aside .history .row", "preview:question"], BASE),
    "permission": (["css:aside .history .row", "preview:permission"], BASE),
}

JS = """({keys, props}) => {
  const mock = document.querySelector('#mock');
  const out = {};
  for (const [key, spec] of Object.entries(keys)) {
    const [sel, index] = spec;
    const all = mock.querySelectorAll(sel);
    const el = all[index ?? 0];
    if (!el) { out[key] = null; continue; }
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const base = mock.getBoundingClientRect();
    const o = { rect: [Math.round(r.x - base.x), Math.round(r.y - base.y), Math.round(r.width), Math.round(r.height)] };
    for (const k of props) o[k] = cs.getPropertyValue(k);
    out[key] = o;
  }
  return out;
}"""


def main():
    (HERE / "proto-styles.orig.json").write_text((HERE / "proto-styles.json").read_text(encoding="utf-8"), encoding="utf-8")
    out = {}
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe")
        pg = b.new_page(viewport={"width": 1700, "height": 1100}, device_scale_factor=1)
        for state, (actions, keys) in STATES.items():
            pg.goto((HERE.parent / "28" / "desktop.html").as_uri())
            pg.click("[data-view=next]")
            for act in actions:
                sel = act[4:] if act.startswith("css:") else f'[data-do="{act}"]:visible'
                pg.locator(sel).first.click(timeout=3000)
                pg.wait_for_timeout(250)
            pg.evaluate("() => { const m=document.querySelector('#mock'); m.style.transform='none'; m.style.zoom='1' }")
            pg.wait_for_timeout(200)
            out[state] = pg.evaluate(JS, {"keys": keys, "props": PROPS})
            missing = [k for k, v in out[state].items() if not v]
            print(state, sum(1 for v in out[state].values() if v), "/", len(keys), "missing:", missing, flush=True)
        b.close()
    (HERE / "proto-styles.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    print("baseline written", flush=True)


if __name__ == "__main__":
    main()
