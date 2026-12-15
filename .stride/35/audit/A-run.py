"""Run real.py jobs read from a UTF-8 JSON file (avoids shell encoding loss).

python A-run.py <jobs.json>
jobs.json: [{"out": "shots/x.png" or "-", "steps": [...]}, ...]
Steps are real.py steps, plus:
  jsclick:<css>   dispatch a full pointer/mouse/click sequence on the first match (no actionability wait)
  jstext:<text>   same, on the smallest element whose trimmed text equals <text>
Each job starts from the reset home state unless its first step is "keep".
"""
import json
import sys

import real
from playwright.sync_api import sync_playwright

CLICK = """(el) => {
  const r = el.getBoundingClientRect();
  const o = {bubbles: true, cancelable: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, button: 0};
  el.dispatchEvent(new PointerEvent('pointerdown', o)); el.dispatchEvent(new MouseEvent('mousedown', o));
  el.dispatchEvent(new PointerEvent('pointerup', o)); el.dispatchEvent(new MouseEvent('mouseup', o));
  el.dispatchEvent(new MouseEvent('click', o));
  return el.tagName + ' ' + (el.innerText || '').trim().slice(0, 30);
}"""


def step(page, s):
    kind, _, arg = s.partition(":")
    if kind == "jsclick":
        print("jsclick ->", page.evaluate(f"(sel) => {{ const el = document.querySelector(sel); return el ? ({CLICK})(el) : 'NOT FOUND' }}", arg), flush=True)
        page.wait_for_timeout(600)
    elif kind == "jsxy":
        x, y = arg.split(",")
        print("jsxy ->", page.evaluate(f"([x, y]) => {{ const el = document.elementFromPoint(x, y); return el ? ({CLICK})(el) : 'NOT FOUND' }}", [float(x), float(y)]), flush=True)
        page.wait_for_timeout(600)
    elif kind == "jstext":
        print("jstext ->", page.evaluate(
            f"""(t) => {{
              const els = [...document.querySelectorAll('button,[role=button],[role=menuitem],[role=option],a,div,span,bdi')]
                .filter(e => (e.innerText || '').trim() === t).sort((a, b) => a.querySelectorAll('*').length - b.querySelectorAll('*').length);
              const el = els[0]; return el ? ({CLICK})(el) : 'NOT FOUND' }}""", arg), flush=True)
        page.wait_for_timeout(600)
    else:
        real.run(page, [s])


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    jobs = json.loads(open(sys.argv[1], encoding="utf-8").read())
    lock = real.locked()
    with sync_playwright() as p:
        browser = p.chromium.connect_over_cdp(f"http://127.0.0.1:{real.PORT}", no_defaults=True)
        page = next(pg for ctx in browser.contexts for pg in ctx.pages
                    if pg.url.startswith(("http", "oc:", "file:")) and "devtools" not in pg.url)
        size = page.evaluate("[innerWidth, innerHeight]")
        if size != [1286, 852]:
            real.resize(page.evaluate("document.title"), size)
            page.wait_for_timeout(600)
        for job in jobs:
            out, steps = job["out"], job["steps"]
            print("== job", out, flush=True)
            keep = steps[:1] == ["keep"]
            steps = steps[1:] if keep else steps
            if not keep:
                page.reload()
                page.wait_for_timeout(1500)
                real.reset(page)
            for s in steps:
                try:
                    step(page, s)
                except Exception as e:
                    print("STEP FAILED", s, ":", str(e).splitlines()[0], flush=True)
            if out != "-":
                page.screenshot(path=out)
                print("saved", out, flush=True)
