"""Dump geometry and type of visible elements, prototype vs the isolated web fixture, for side-by-side checks.

python measure.py proto <x0,y0,x1,y1> [data-do actions...]
python measure.py app <x0,y0,x1,y1> [mode] [click:text ...]
Only leaf-ish elements (text, buttons, inputs, svg) inside the region are listed.
"""
import os
import subprocess
import sys
import time
from pathlib import Path
from urllib.parse import urlencode

from playwright.sync_api import expect, sync_playwright

DUMP = """(region) => {
  const [x0, y0, x1, y1] = region
  const out = []
  for (const el of document.querySelectorAll('body *')) {
    const r = el.getBoundingClientRect()
    if (!r.width || !r.height || r.right < x0 || r.left > x1 || r.bottom < y0 || r.top > y1) continue
    const cs = getComputedStyle(el)
    if (cs.visibility === 'hidden' || cs.opacity === '0') continue
    const own = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent.trim()).join('').slice(0, 24)
    const interesting = own || ['BUTTON','INPUT','TEXTAREA','svg','LABEL','SECTION'].includes(el.tagName)
      || el.getAttribute('contenteditable') || el.dataset.component || el.getAttribute('role')
      || (cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && r.width > 20) || cs.borderTopWidth !== '0px'
    if (!interesting || el.closest('svg') && el.tagName !== 'svg') continue
    out.push([el.tagName.toLowerCase() + (el.dataset.slot ? '[' + el.dataset.slot + ']' : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : ''),
      own, Math.round(r.left - x0), Math.round(r.top - y0), Math.round(r.width), Math.round(r.height),
      cs.fontSize, cs.fontWeight, cs.color, cs.backgroundColor, cs.borderRadius, cs.padding, cs.borderTopWidth + ' ' + cs.borderTopColor].join(' | '))
  }
  return out
}"""

kind, region, rest = sys.argv[1], [int(v) for v in sys.argv[2].split(",")], sys.argv[3:]
server = "http://127.0.0.1:4363"
child = None
with sync_playwright() as p:
    browser = p.chromium.launch(channel="msedge")
    if kind == "proto":
        page = browser.new_page(viewport={"width": 1700, "height": 1100})
        page.goto((Path(__file__).parent.parent / "28" / "desktop.html").as_uri())
        page.click("[data-view=next]")
        for action in rest:
            page.locator(f'[data-do="{action}"]:visible').first.click(timeout=3500)
            page.wait_for_timeout(300)
        box = page.locator("#mock").bounding_box()
        scale = box["width"] / 1286
        page.evaluate("s => { document.querySelector('#mock').style.zoom = 1 / s }", scale) if abs(scale - 1) > 0.01 else None
        box = page.locator("#mock").bounding_box()
        offset = [box["x"], box["y"]]
    elif kind == "dev":
        browser = p.chromium.connect_over_cdp("http://127.0.0.1:6418")
        page = next(pg for ctx in browser.contexts for pg in ctx.pages if pg.url.startswith("http") and "devtools" not in pg.url)
        for action in rest:
            page.get_by_text(action, exact=True).first.click()
            page.wait_for_timeout(500)
        offset = [0, 0]
    else:
        mode = rest[0] if rest else "both"
        child = subprocess.Popen([sys.executable, "-X", "utf8", str(Path(__file__).parent.parent / "31" / "serve.py")],
                                 env={**os.environ, "BEAN31_MODE": mode})
        time.sleep(1.5)
        page = browser.new_page(viewport={"width": 1286, "height": 852 + 44}, service_workers="block")
        page.goto(server + "/e2e/utils/windows-menu.html?" + urlencode({"server": server}))
        page.locator("#vertical-tabs-sidebar").get_by_role("button", name="手机和电脑的启动画面", exact=True).click()
        page.wait_for_timeout(2500)
        for action in rest[1:]:
            page.get_by_text(action.split(":", 1)[1], exact=True).first.click()
            page.wait_for_timeout(400)
        offset = [0, 44]
    x0, y0 = offset[0] + region[0], offset[1] + region[1]
    for line in page.evaluate(DUMP, [x0, y0, offset[0] + region[2], offset[1] + region[3]]):
        print(line)
    browser.close()
if child:
    child.terminate()
