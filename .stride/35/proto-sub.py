"""Screenshot the subagent states of the fourth-draft prototype (.stride/28/desktop.html), and fail on page errors."""
import sys
from pathlib import Path
from shutil import which

from playwright.sync_api import expect, sync_playwright

out = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)
with sync_playwright() as p:
    edge = Path("C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe")
    browser = p.chromium.launch(executable_path=str(edge) if edge.exists() else which("chromium"))
    page = browser.new_page(viewport={"width": 1700, "height": 1100})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto((Path(__file__).parent.parent / "28" / "desktop.html").as_uri())
    page.click("[data-view=next]")

    def shot(name):
        page.wait_for_timeout(350)
        page.locator("#mock").screenshot(path=str(out / f"sub-{name}.png"), animations="disabled")
        print(out / f"sub-{name}.png")

    page.locator('[data-do="preview:subagent"]:visible').first.click()
    shot("1-expanded")
    page.locator('[data-do="subtoggle"]').click()
    shot("2-collapsed")
    page.locator('.subrow[data-do="subopen:0"]').click()
    shot("3-child-running")
    page.locator('[data-do="substop:0"]').first.click()
    shot("4-child-stopped")
    page.locator('.titlebar [data-do="subback"]').click()
    page.locator('.subrow[data-do="subopen:3"]').click()
    shot("5-child-failed")
    page.locator('.subbar [data-do="subback"]').click()
    shot("6-back")
    assert not errors, errors
    browser.close()
