"""Capture the fourth-draft prototype (.stride/28/desktop.html) window at 1:1 (1286x852).

python proto.py <out.png> [step ...]
Steps (run in order, 400 ms apart):
  do:<data-do value>     click the first button with that data-do inside the mock window or layer
  page:<home|draft|thread>  click the board page tab
  text:<visible text>    click the first element with that exact text inside the mock window
  css:<selector>         click the first element matching the selector
  hover:<selector>       hover the first element matching the selector
  right:<selector>       right-click the first element matching the selector
  key:<Key>              press a key
  type:<text>            type text into the focused element
  eval:<js>              evaluate JavaScript in the page
  dump                   print the visible text of the mock window after the steps
"""
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

PROTO = (Path(__file__).resolve().parents[2] / "28" / "desktop.html").as_uri()


def run(page, steps):
    mock = page.locator("#mock")
    for step in steps:
        kind, _, arg = step.partition(":")
        if kind == "do":
            # Board footer buttons (preview:question, preview:permission, preview:subagent, simulate) sit outside the window.
            page.locator(f'#mock [data-do="{arg}"], #layer [data-do="{arg}"], footer [data-do="{arg}"]').first.click()
        elif kind == "page":
            page.locator(f'[data-page="{arg}"]').click()
        elif kind == "text":
            mock.get_by_text(arg, exact=True).first.click()
        elif kind == "css":
            page.locator(arg).first.click()
        elif kind == "hover":
            page.locator(arg).first.hover()
        elif kind == "right":
            page.locator(arg).first.click(button="right")
        elif kind == "key":
            page.keyboard.press(arg)
        elif kind == "type":
            page.keyboard.type(arg)
        elif kind == "eval":
            print(page.evaluate(arg))
        elif kind == "dump":
            print(mock.inner_text())
            continue
        page.wait_for_timeout(400)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    out, steps = sys.argv[1], sys.argv[2:]
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="msedge")
        page = browser.new_page(viewport={"width": 1600, "height": 1100}, locale="zh-CN")
        page.goto(PROTO)
        page.evaluate("document.body.classList.add('wideview'); fit()")
        page.wait_for_timeout(300)
        run(page, steps)
        page.mouse.move(0, 0) if not any(s.startswith("hover:") for s in steps) else None
        page.locator("#mock").screenshot(path=out)
        print(out)
        browser.close()
