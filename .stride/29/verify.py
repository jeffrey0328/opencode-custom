"""Build the real relay entry and an isolated desktop renderer. Pass --record TOOLBOX/scripts/capture_browser.py to film."""
import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from contextlib import contextmanager, suppress
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

HERE = Path(__file__).resolve().parent
APP = HERE.parents[1] / "packages/app"
BRAND = '[data-component="brand-splash"]'
SIZE = {"phone": (390, 844), "desktop": (1286, 852)}
NOW = int(time.time() * 1000)
PROJECT = dict(id="proj_bean", name="产品设计", worktree="/demo", canonical="/demo", vcs="git",
               sandboxes=[], time=dict(created=NOW, updated=NOW, active=NOW))
LOCATION = dict(directory="/demo", project=dict(id=PROJECT["id"], directory="/demo", canonical="/demo"))
SESSIONS = [
    dict(id=f"ses_bean{i}", title=title, projectID=PROJECT["id"], location=dict(directory="/demo"),
         time=dict(created=NOW - i * 60000, updated=NOW - i * 60000), agent="build", cost=0,
         tokens=dict(input=0, output=0, reasoning=0, cache=dict(read=0, write=0)))
    for i, title in enumerate(["整理项目进度", "讨论首页布局"])
]


def build(root):
    for mode, directory in [("none", "desktop"), ("relay", "blackbean")]:
        result = subprocess.run(
            ["node", HERE / "build.mjs", root / directory], cwd=APP, capture_output=True,
            env=dict(os.environ, OPENCODE_CHANNEL="latest", VITE_OPENCODE_SERVER_MODE=mode, NODE_ENV="production"),
        )
        if result.returncode:
            raise RuntimeError(result.stderr.decode(errors="replace")[-3000:])


class Preview(SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def handle(self):
        # Closing the isolated browser drops the open event stream.
        with suppress(ConnectionError):
            super().handle()

    def log_message(self, *_):
        pass

    def end_headers(self):
        self.send_header("Content-Security-Policy", "connect-src 'self' data: blob:")
        super().end_headers()

    def reply(self, data):
        body = json.dumps(data).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        self.rfile.read(int(self.headers.get("Content-Length", "0")))
        if "/rpc/opencode.goal/get" in self.path:
            return self.reply({"output": None})
        self.send_response(204)
        self.end_headers()

    def do_GET(self):
        url = urlsplit(self.path)
        if url.path == "/opencode/hub/devices":
            return self.reply([dict(id="demo", name="工作电脑", online=True)])
        if "/api/" in url.path:
            route = url.path.split("/api/")[1]
            if route == "event":
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream")
                self.end_headers()
                self.wfile.write(b'data: {"id":"evt_demo","type":"server.connected","data":{}}\n\n')
                return
            return self.reply({
                "info": dict(version="2.4.9", hostname="工作电脑", urls=[], pid=1, paths=dict(tmp="/demo")),
                "location": LOCATION,
                "config": [],
                "experimental/flag": dict(location=LOCATION, data={}),
                "vcs": dict(location=LOCATION, data={"branch": {"current": "main", "default": "main"}}),
                "mcp/resource": dict(location=LOCATION, data=dict(resources=[], templates=[])),
                "project": [PROJECT],
                "session": dict(data=SESSIONS if "parentID=null" in url.query else [], cursor={}),
                "session/active": dict(data={}),
                **{f"session/{item['id']}": dict(data=item) for item in SESSIONS},
            }.get(route, dict(location=LOCATION, data=[], cursor={})))
        if not url.path.startswith("/blackbean/"):
            self.path = "/desktop" + ("/desktop.html" if url.path == "/" and url.query != "web" else self.path)
        super().do_GET()


@contextmanager
def serve(root):
    for directory in ["desktop", "blackbean"]:
        shutil.copyfile(APP / "public/assets/Inter.ttf", root / directory / "assets/Inter.ttf")
        index = root / directory / "index.html"
        html = index.read_text(encoding="utf8")
        locale = """<script>localStorage.setItem('opencode.global.dat:language','{"locale":"zh"}')</script>"""
        # Only for recording: the capture tool starts after DOMContentLoaded. Hold frame zero
        # until its pointer arrives, then let the original CSS animations run at normal speed.
        preroll = """
        <script>
          if (location.hash === '#film') {
            const style = document.createElement('style')
            style.textContent = '[data-component="brand-splash"],[data-component="brand-splash"] * {animation-play-state: paused !important}'
            document.head.append(style)
            window.addEventListener('mousemove', () => setTimeout(() => style.remove(), 350), {once:true})
          }
        </script>"""
        index.write_text(html.replace("<head>", "<head>" + locale + preroll), encoding="utf8")
    index = (root / "desktop/index.html").read_text(encoding="utf8")
    (root / "desktop/desktop.html").write_text(index.replace('src="/web.js"', 'src="/desktop.js"'), encoding="utf8")
    with ThreadingHTTPServer(("localhost", 0), partial(Preview, directory=str(root))) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            yield f"http://localhost:{server.server_port}/"
        finally:
            server.shutdown()


def launch(pw):
    return pw.chromium.launch(channel="msedge" if sys.platform == "win32" else None)


def open_page(browser, device, reduced=False):
    width, height = SIZE[device]
    page = browser.new_page(viewport={"width": width, "height": height}, locale="zh-CN",
                            service_workers="block", reduced_motion="reduce" if reduced else "no-preference")
    page.set_default_timeout(8000)
    page.add_init_script("""
        window.mounts = 0
        window.fade = false
        const seen = new WeakSet()
        const recordFade = event => {
          if (event.target.matches('[data-component="brand-splash"],[data-component="startup-overlay"]'))
            window.fade = true
        }
        document.addEventListener("transitionstart", recordFade)
        document.addEventListener("animationstart", recordFade)
        new MutationObserver(() => {
          const splash = document.querySelector('[data-component="brand-splash"]')
          if (!splash || seen.has(splash)) return
          seen.add(splash)
          window.mounts++
        }).observe(document, { childList: true, subtree: true })
    """)
    return page


def frame(splash, at):
    return splash.evaluate("""(el, at) => {
        for (const animation of el.getAnimations({subtree:true})) {
            animation.pause()
            animation.currentTime = at
        }
        const [left, right] = el.querySelectorAll('g > g')
        const distance = right.getBoundingClientRect().top - left.getBoundingClientRect().top
        const name = el.querySelector('b')
        return {distance, opacity: Number(getComputedStyle(name).opacity),
                mark: el.querySelector('svg').getBoundingClientRect(), name: name.getBoundingClientRect()}
    }""", at)


def check_animation(browser, url, device, record):
    phone = device == "phone"
    page = open_page(browser, device)
    page.goto(url + ("blackbean/" if phone else "?returning&manual"), wait_until="domcontentloaded")
    splash = page.locator(BRAND)
    first = frame(splash, 58)
    expect(splash).to_have_text("黑豆BlackBean")
    page.evaluate("document.fonts.ready")
    if record:
        page.screenshot(path=HERE / f"{device}-start.png")
    joined = frame(splash, 680)
    assert first["distance"] > 2 * joined["distance"] > 0, (first, joined)
    assert first["opacity"] == 0 and joined["opacity"] > .99
    mark, name = joined["mark"], joined["name"]
    if phone:
        assert mark["bottom"] < name["top"] and mark["width"] == 103
        expect(splash).to_have_css("pointer-events", "none")
    else:
        assert mark["right"] < name["left"] and mark["width"] == 122
        assert splash.evaluate("el => getComputedStyle(el.parentNode).webkitAppRegion") == "drag"
    if record:
        page.screenshot(path=HERE / f"{device}.png")
    row = page.get_by_text(SESSIONS[0]["title"], exact=True)
    expect(row).to_be_visible()
    before = row.bounding_box()
    splash.evaluate("el => el.getAnimations({subtree:true}).forEach(a => a.play())")
    if not phone:
        page.evaluate("window.dispatchEvent(new Event('ready'))")
    expect(splash).to_have_count(0)
    assert page.evaluate("window.fade")
    assert row.bounding_box() == before
    if record:
        page.screenshot(path=HERE / f"{device}-home.png")
    for i, session in enumerate(SESSIONS):
        if i:
            page.get_by_role("button", name="返回会话列表" if phone else "主页", exact=True).click()
        page.get_by_text(session["title"], exact=True).click()
        page.wait_for_url(f"**/session/{session['id']}")
        expect(page.get_by_role("textbox", name="提示词")).to_be_editable()
        assert page.evaluate("window.mounts") == 1
    print(device, "separation px:", round(first["distance"]), "->", round(joined["distance"]),
          "home stayed still, switched conversations without replay")
    page.close()


def check_variants(browser, url):
    for reduced in (False, True):
        page = open_page(browser, "desktop", reduced)
        page.goto(url + "?preview&manual")
        splash = page.locator(BRAND)
        expect(splash).to_be_visible()
        assert splash.evaluate("el => el.getAnimations({subtree:true}).length === 0") == reduced
        page.evaluate("document.documentElement.dir = 'rtl'")
        assert splash.evaluate("el => getComputedStyle(el).direction") == "ltr"
        page.evaluate("window.dispatchEvent(new Event('ready'))")
        expect(splash).to_have_count(0)
        expect(page.get_by_role("textbox", name="搜索会话")).to_be_editable()
        assert page.evaluate("window.fade") != reduced
        page.close()
    page = open_page(browser, "phone", reduced=True)
    page.goto(url + "blackbean/")
    expect(page.get_by_text(SESSIONS[0]["title"], exact=True)).to_be_visible()
    assert page.evaluate("window.mounts") == 0
    page.close()

    page = open_page(browser, "phone")
    page.route("**/hub/devices", lambda route: route.fulfill(status=503))
    page.goto(url + "blackbean/")
    expect(page.get_by_role("alert")).to_contain_text("无法连接")
    link = page.get_by_role("textbox", name="粘贴配对链接")
    link.click()
    expect(link).to_be_focused()
    expect(page.locator(BRAND)).to_have_count(0)
    page.unroute("**/hub/devices")
    page.evaluate("window.dispatchEvent(new Event('online'))")
    expect(page.get_by_text(SESSIONS[0]["title"], exact=True)).to_be_visible()
    expect(page.get_by_role("alert")).to_have_count(0)
    assert page.evaluate("window.mounts") == 1
    page.close()

    page = open_page(browser, "desktop")
    page.goto(url + "?web")
    expect(page.get_by_role("textbox", name="配对链接")).to_be_editable()
    assert page.evaluate("window.mounts") == 0
    page.close()
    print("First launch, reduced motion, offline pairing, recovery and ordinary web entry OK")


def verify(root, record=None):
    with serve(root) as url, sync_playwright() as pw:
        browser = launch(pw)
        for device in SIZE:
            check_animation(browser, url, device, record)
        check_variants(browser, url)
        browser.close()
        if record:
            for device, (width, height) in SIZE.items():
                subprocess.run([
                    sys.executable, "-X", "utf8", record, "video", "--task-id", "489", "--criterion-id", "1721",
                    "--url", url + ("blackbean/" if device == "phone" else "?preview") + "#film",
                    "--viewport", f"{width}x{height}", "--settle-ms", "0", "--hold-ms", "3000",
                    "--out", HERE / f"{device}.mp4",
                ], check=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--record", type=Path)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="launch-") as temp:
        build(Path(temp))
        verify(Path(temp), args.record)
