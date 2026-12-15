"""Screenshot the request cards from the isolated #31 web fixture (127.0.0.1:4363 only).

python dev-shot.py <output-dir> [both|question|permission ...]
Build first: from packages/app, bun ../../.stride/30/build.mjs %TEMP%/opencode/bean31-build
"""
import os
import subprocess
import sys
import time
from pathlib import Path
from urllib.parse import urlencode

from playwright.sync_api import expect, sync_playwright

server = "http://127.0.0.1:4363"
out = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)
serve = Path(__file__).resolve().parent.parent / "31" / "serve.py"
for mode in sys.argv[2:] or ["both", "question", "permission"]:
    child = subprocess.Popen([sys.executable, "-X", "utf8", str(serve)], env={**os.environ, "BEAN31_MODE": mode})
    try:
        time.sleep(1.5)
        with sync_playwright() as p:
            browser = p.chromium.launch(channel="msedge")
            page = browser.new_page(viewport={"width": 1286, "height": 852 + 44}, service_workers="block")
            page.goto(server + "/e2e/utils/windows-menu.html?" + urlencode({"server": server}))
            page.locator("#vertical-tabs-sidebar").get_by_role("button", name="手机和电脑的启动画面", exact=True).click()
            expect(page.locator('[data-component="dock-prompt"]').first).to_be_visible(timeout=30000)
            page.wait_for_timeout(800)
            page.screenshot(path=str(out / f"dev-{mode}.png"), clip={"x": 0, "y": 44, "width": 1286, "height": 852})
            print(out / f"dev-{mode}.png")
            browser.close()
    finally:
        child.terminate()
        child.wait()
