"""Drive the isolated audit dev desktop over CDP (port 9444). Never the user's trial or installed app.

python real.py <out.png|-> [step ...]
Steps (run in order, 500 ms apart):
  text:<visible text>   click the first element with that exact text
  role:<role>=<name>    click the first element with that role and accessible name
  css:<selector>        click the first element matching the selector
  hover:<selector>      hover the first element matching the selector
  right:<selector>      right-click the first element matching the selector
  key:<Key>             press a key
  type:<text>           type text into the focused element
  goto:<hash or path>   navigate the window to that app route
  wait:<ms>             wait
  eval:<js>             evaluate JavaScript and print the result
  dump                  print the visible text of the page
Pass "-" as the output to skip the screenshot.
"""
import json
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

PORT = 9555
HOME = "/"


def resize(title, size):
    # Only the dev Electron window (node_modules electron.exe) of the audit home is touched.
    import ctypes
    import psutil
    import win32con
    import win32gui
    import win32process
    ctypes.windll.user32.SetProcessDpiAwarenessContext(-4)
    found = []

    def visit(hwnd, _):
        if not win32gui.IsWindowVisible(hwnd) or win32gui.GetClassName(hwnd) != "Chrome_WidgetWin_1":
            return
        _, pid = win32process.GetWindowThreadProcessId(hwnd)
        try:
            proc = psutil.Process(pid)
            if "node_modules" in proc.exe() and proc.environ().get("OPENCODE_DESKTOP_TEST_ROOT") == r"C:\bean-audit-dev":
                found.append(hwnd)
        except psutil.Error:
            pass
    win32gui.EnumWindows(visit, None)
    hwnd = found[0]
    if win32gui.IsIconic(hwnd):
        win32gui.ShowWindow(hwnd, 9)
    left, top, right, bottom = win32gui.GetWindowRect(hwnd)
    scale = ctypes.windll.user32.GetDpiForWindow(hwnd) / 96
    win32gui.SetWindowPos(hwnd, win32con.HWND_TOPMOST, 0, 0, right - left + round((1286 - size[0]) * scale),
                          bottom - top + round((852 - size[1]) * scale),
                          win32con.SWP_NOACTIVATE)


def run(page, steps):
    # The lock is shared: a missing element must fail fast instead of holding everyone for 30 s.
    page.set_default_timeout(5000)
    for step in steps:
        kind, _, arg = step.partition(":")
        if kind == "text":
            page.get_by_text(arg, exact=True).first.click()
        elif kind == "role":
            role, _, name = arg.partition("=")
            page.get_by_role(role, name=name, exact=True).first.click()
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
        elif kind == "goto":
            page.evaluate("(p) => { location.href = p }", arg)
        elif kind == "wait":
            page.wait_for_timeout(int(arg))
            continue
        elif kind == "eval":
            print(json.dumps(page.evaluate(arg), ensure_ascii=False, indent=1))
            continue
        elif kind == "dump":
            print(page.locator("body").inner_text())
            continue
        page.wait_for_timeout(500)


def locked():
    # Several auditors share one window: each call holds the lock for its whole sequence.
    import msvcrt
    import time
    handle = open(Path(__file__).with_name("real.lock"), "a+")
    while True:
        try:
            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
            return handle
        except OSError:
            time.sleep(0.3)


def reset(page):
    for _ in range(3):
        page.keyboard.press("Escape")
        page.wait_for_timeout(150)
    page.evaluate("(p) => { if (location.origin + location.pathname + location.hash !== p) location.href = p }", "http://localhost:5173/")
    page.wait_for_timeout(900)
    page.evaluate("""() => {
      document.querySelector('[aria-label="首页"]')?.click()
      const input = document.querySelector('[data-component="composer-editor"]')
      if (input) {
        input.focus()
        document.execCommand?.('selectAll')
        document.execCommand?.('delete')
        input.dispatchEvent(new InputEvent('input', { bubbles: true }))
      }
    }""")
    page.wait_for_timeout(500)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    out, steps = sys.argv[1], sys.argv[2:]
    keep = steps[:1] == ["keep"]
    steps = steps[1:] if keep else steps
    lock = locked()
    with sync_playwright() as p:
        browser = p.chromium.connect_over_cdp(f"http://127.0.0.1:{PORT}", no_defaults=True)
        candidates = [pg for ctx in browser.contexts for pg in ctx.pages
                      if pg.url.startswith(("http", "oc:", "file:")) and "devtools" not in pg.url]
        page = next((pg for pg in candidates if "localhost" in pg.url), candidates[0])
        size = page.evaluate("[innerWidth, innerHeight]")
        # Keep the shared window above the desktop so Chromium does not suspend hidden pages mid-animation.
        resize(page.evaluate("document.title"), size)
        page.wait_for_timeout(600)
        if not keep:
            reset(page)
        run(page, steps)
        if out != "-":
            page.screenshot(path=out)
            print(out, page.evaluate("[innerWidth, innerHeight]"), page.url)
