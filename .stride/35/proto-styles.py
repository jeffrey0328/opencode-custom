"""Extract the fourth draft's computed styles + geometry as the 1:1 baseline.

Writes .stride/35/proto-styles.json: per state, per selector, the computed
color/font/radius/spacing/size values and bounding box at 1286x852.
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
    "gap", "width", "height", "min-height", "box-shadow", "opacity",
]

STATES = {
    "home": ([], [
        "aside", ".search", ".search input", ".launch", ".launch svg", ".grouphead",
        ".project", ".project .folder", ".row", ".row time", ".foot button",
        "header", ".crumb", ".slash", ".win", ".welcome", ".brand",
        ".brand b", ".brand small", ".projectChoice", ".compose", ".compose textarea", ".sendrow",
        ".send", ".send[disabled]", ".recent", ".recent h2", ".recent button", ".recent svg",
        ".recent small", ".recent time",
    ]),
    "chat": (["css:aside .history .row"], [
        "header", ".crumb", ".chat", ".row.active", ".compose", ".send",
    ]),
    "side-chooser": (["tools"], [
        ".side", ".sideTabBar", ".sideTabBar .sheet", ".sideTabBar .sheet.active",
        ".sideTabBar button", ".side .workspaceChooser", ".side .workspaceChooser button",
        ".side .workspaceChooser .ico", ".splitter[data-edge=right]",
    ]),
    "side-files": (["tools", "pick:files"], [
        ".side", ".side .tree", ".side .document", ".side .panehead", ".side .panehead button",
    ]),
    "overlay": (["tools", "pick:files", 'css:.side [data-do^="detachSide:"]'], [
        ".overlay", ".overlayBody", ".overlayHead", ".overlayHead .back", ".overlayHead .topic",
    ]),
    "settings": (["more", "settings"], [
        ".modal.settingsDialog", ".settingsNav", ".settingsNav .setting",
        ".settingsNav .setting[aria-pressed=true]", ".settingsScroll", ".settingsBody h2",
        ".settingsBody .field", ".switch", ".picker",
    ]),
    "picker": (["model"], [
        ".modelPicker", ".modelSearch", ".providerRow", "[data-do=pickerAddProvider]",
    ]),
    "picker-models": (["model", "pickProvider:0"], [
        ".modelRow", ".modelName", ".modelRow small",
    ]),
    "question": (["css:aside .history .row", "preview:question"], [
        ".requestCard", ".requestCard h3", ".requestOption", ".ownAnswer input",
        ".requestFoot .dark", ".requestHead .ico",
    ]),
    "permission": (["css:aside .history .row", "preview:permission"], [
        ".requestCard", ".requestCard h3", ".requestOption", ".requestFoot .dark",
    ]),
}


def main():
    out = {}
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe")
        pg = b.new_page(viewport={"width": 1700, "height": 1100}, device_scale_factor=1)
        for state, (actions, selectors) in STATES.items():
            pg.goto((HERE.parent / "28" / "desktop.html").as_uri())
            pg.click("[data-view=next]")
            for act in actions:
                sel = act[4:] if act.startswith("css:") else f'[data-do="{act}"]:visible'
                pg.locator(sel).first.click(timeout=3000)
                pg.wait_for_timeout(250)
            pg.evaluate("() => { const m=document.querySelector('#mock'); m.style.transform='none'; m.style.zoom='1' }")
            pg.wait_for_timeout(250)
            rows = {}
            for sel in selectors:
                data = pg.evaluate("""(sel) => {
                  const el = document.querySelector(sel);
                  if (!el) return null;
                  const cs = getComputedStyle(el);
                  const r = el.getBoundingClientRect();
                  const o = { rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)] };
                  for (const k of %s) o[k] = cs.getPropertyValue(k);
                  return o;
                }""" % json.dumps(PROPS), sel)
                rows[sel] = data
            out[state] = rows
            missing = [s for s, v in rows.items() if not v]
            print(state, sum(1 for v in rows.values() if v), "/", len(selectors), "missing:", missing, flush=True)
        b.close()
    (HERE / "proto-styles.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    print("baseline written", flush=True)


if __name__ == "__main__":
    main()