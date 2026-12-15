"""Attach to the isolated dev desktop (CDP 6418) to screenshot or probe. Never the user's app or the packaged trial.

python cdp.py shot <out.png> [text-to-click ...]
python cdp.py eval "<js>"
"""
import json
import sys
from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    browser = p.chromium.connect_over_cdp("http://127.0.0.1:6418")
    page = next(pg for ctx in browser.contexts for pg in ctx.pages if pg.url.startswith("http") and "devtools" not in pg.url)
    if sys.argv[1] == "eval":
        print(json.dumps(page.evaluate(sys.argv[2]), ensure_ascii=False, indent=1))
    else:
        for text in sys.argv[3:]:
            page.get_by_text(text, exact=True).first.click()
            page.wait_for_timeout(500)
        page.screenshot(path=sys.argv[2])
        print(sys.argv[2], page.viewport_size, page.url)
    browser.close()
