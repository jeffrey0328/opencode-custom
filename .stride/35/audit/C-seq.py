"""Run one real-app sequence under the shared window lock, with several screenshots.

python C-seq.py <steps.txt>
Steps are the real.py steps plus `shot:<path>`, which saves a screenshot at that point.
Each run starts from home unless the first line is `keep`.
"""
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
import real

if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    lines = [line.strip() for line in Path(sys.argv[1]).read_text(encoding="utf-8").splitlines() if line.strip()]
    keep = lines[:1] == ["keep"]
    lines = lines[1:] if keep else lines
    lock = real.locked()
    with sync_playwright() as p:
        browser = p.chromium.connect_over_cdp(f"http://127.0.0.1:{real.PORT}", no_defaults=True)
        page = next(pg for ctx in browser.contexts for pg in ctx.pages
                    if pg.url.startswith(("http", "oc:", "file:")) and "devtools" not in pg.url)
        size = page.evaluate("[innerWidth, innerHeight]")
        if size != [1286, 852]:
            real.resize(page.evaluate("document.title"), size)
            page.wait_for_timeout(600)
        if not keep:
            real.reset(page)
        pending = []
        for step in lines:
            if step.startswith("shot:"):
                real.run(page, pending)
                pending = []
                page.screenshot(path=step[5:])
                print(step[5:], flush=True)
            else:
                pending.append(step)
        real.run(page, pending)
