"""Run real-app steps under the shared window lock; screenshots with longer timeout and retry.

python R-run.py <steps.txt>
Steps are real.py steps plus:
  shot:<path>     save screenshot at that point
  jsclick:<css>   click via element.click()
Each run starts from home unless the first line is `keep`.
"""
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
import real


def unminimize():
    import win32con
    import win32gui
    import win32process
    import psutil

    def visit(hwnd, _):
        if win32gui.IsWindowVisible(hwnd) and win32gui.GetClassName(hwnd) == "Chrome_WidgetWin_1":
            _, pid = win32process.GetWindowThreadProcessId(hwnd)
            try:
                proc = psutil.Process(pid)
                if "node_modules" in proc.exe() and proc.environ().get("OPENCODE_DESKTOP_TEST_ROOT") == r"C:\bean-audit-dev":
                    print("window", hwnd, "iconic", win32gui.IsIconic(hwnd), flush=True)
                    if win32gui.IsIconic(hwnd):
                        win32gui.ShowWindow(hwnd, win32con.SW_RESTORE)
            except psutil.Error:
                pass

    win32gui.EnumWindows(visit, None)


def setup(page, tool):
    page.evaluate("() => { const e = document.querySelector('button[aria-label=\"展开侧边栏\"]'); if (e) e.click() }")
    page.wait_for_timeout(400)
    ok = page.evaluate("""() => {
      const b = document.querySelector('button.conversation-row[aria-label="多设备连接方案"]')
        || [...document.querySelectorAll('button')].find(x => (x.getAttribute('aria-label') || '').includes('多设备连接方案'));
      if (b) { b.click(); return true }
      return false
    }""")
    print("setup conv", ok, flush=True)
    page.wait_for_timeout(1200)
    has = page.evaluate("() => { const a = document.querySelector('aside[aria-label=\"审查和文件\"]'); return !!(a && a.getBoundingClientRect().width > 50) }")
    if not has:
        page.evaluate("() => { const b = document.querySelector('button[aria-label=\"切换工作区\"]'); if (b) b.click() }")
        page.wait_for_timeout(1000)
    title = page.evaluate("() => (document.querySelector('button.workspace-switch')?.innerText || '').trim()")
    chooser = page.evaluate("() => !!document.querySelector('.workspace-chooser')")
    print("setup title", repr(title), "chooser", chooser, flush=True)
    if chooser:
        ok = page.evaluate("""(t) => {
          const btns = [...document.querySelectorAll('.workspace-chooser button')];
          const b = btns.find(x => (x.innerText || '').trim() === t) || btns.find(x => (x.innerText || '').includes(t));
          if (b) { b.click(); return true } return false
        }""", tool)
        print("setup pick", ok, flush=True)
        page.wait_for_timeout(1600)
    elif title != tool:
        page.locator("button.workspace-switch").first.click()
        page.wait_for_timeout(500)
        page.get_by_role("menuitemcheckbox", name=tool).first.click()
        page.wait_for_timeout(1600)
    title2 = page.evaluate("() => (document.querySelector('button.workspace-switch')?.innerText || '').trim()")
    print("setup active", repr(title2), flush=True)


def shoot(page, path):
    for attempt in range(3):
        try:
            page.screenshot(path=path, timeout=20000)
            print("shot", path, flush=True)
            return
        except Exception as e:
            print("shot failed", path, attempt, str(e).splitlines()[0], flush=True)
            page.wait_for_timeout(800)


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
        unminimize()
        page.wait_for_timeout(400)
        size = page.evaluate("[innerWidth, innerHeight]")
        if size != [1286, 852]:
            real.resize(page.evaluate("document.title"), size)
            page.wait_for_timeout(600)
        if not keep:
            for _ in range(3):
                page.keyboard.press("Escape")
                page.wait_for_timeout(150)
            page.evaluate("() => { if (location.pathname !== '/' || location.hash) location.href = '/' }")
            page.wait_for_timeout(1800)
        pending = []
        for step in lines:
            if step.startswith("shot:"):
                real.run(page, pending)
                pending = []
                page.wait_for_timeout(350)
                shoot(page, step[5:])
            elif step.startswith("setup:"):
                real.run(page, pending)
                pending = []
                setup(page, step[6:])
            elif step.startswith("jsclick:"):
                real.run(page, pending)
                pending = []
                r = page.evaluate("(s) => { const e = document.querySelector(s); if (!e) return 'NOT FOUND'; e.click(); return 'ok ' + (e.innerText||e.getAttribute('aria-label')||'').slice(0,30) }", step[8:])
                print("jsclick", step[8:], r, flush=True)
                page.wait_for_timeout(500)
            else:
                pending.append(step)
        real.run(page, pending)
