"""Screenshot the fourth-draft prototype (.stride/28/desktop.html) at 1286x852 for side-by-side checks.

python proto.py <output.png> [data-do action ...]
"""
import sys
from pathlib import Path
from shutil import which

from playwright.sync_api import sync_playwright

output, actions = Path(sys.argv[1]), sys.argv[2:]
with sync_playwright() as p:
    edge = Path("C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe")
    browser = p.chromium.launch(executable_path=str(edge) if edge.exists() else which("chromium"))
    page = browser.new_page(viewport={"width": 1700, "height": 1100}, device_scale_factor=1)
    page.goto((Path(__file__).parent.parent / "28" / "desktop.html").as_uri())
    page.click("[data-view=next]")
    for action in actions:
        if action.startswith("css:"):
            page.locator(action[4:]).first.click(timeout=3500)
        else:
            page.locator(f'[data-do="{action}"]:visible').first.click(timeout=3500)
        page.wait_for_timeout(400)
    page.evaluate("""() => { const m = document.querySelector('#mock'); m.style.transform = 'none'; m.style.zoom = '1' }""")
    page.wait_for_timeout(300)
    page.locator("#mock").screenshot(path=str(output), animations="disabled")
    box = page.locator("#mock").bounding_box()
    print(output, box["width"], box["height"])
    browser.close()
