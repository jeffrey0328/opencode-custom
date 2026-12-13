"""Run from the app directory after building the phone site."""
import base64
import hashlib
import json
import re
from pathlib import Path
from urllib.parse import urljoin
from playwright.sync_api import sync_playwright, expect

dist = Path("dist")
config = Path("../../services/relay/deploy/phone.conf").read_text("utf8")
retire = re.search(r"return 200 '(.+?)';", config).group(1)
manifest = json.loads((dist / "site.webmanifest").read_bytes())
assert manifest["id"] == "/opencode/"
assert manifest["scope"] == manifest["start_url"] == "/blackbean/"
assert all(icon["src"].startswith("/blackbean/icons/") for icon in manifest["icons"])
worker = (dist / "sw.js").read_text("utf8")
files = re.findall(r'url:"([^"]+)",revision:(?:"[^"]*"|null),integrity:"sha256-([^"]+)"', worker)
assert files and "/blackbean/index.html" in worker
for name, digest in files:
    assert base64.b64encode(hashlib.sha256((dist / name).read_bytes()).digest()).decode() == digest, name

# The replacement worker must relinquish only the old scope, without navigating an active draft away.
with sync_playwright() as p:
    browser = p.chromium.launch(channel="msedge")
    context = browser.new_context(is_mobile=True, has_touch=True, viewport={"width": 390, "height": 844})
    page = context.new_page()
    origin = "https://example.org"
    old = origin + "/opencode/"
    new = origin + "/blackbean/"
    def serve(route):
        url = route.request.url
        if url == old + "sw.js":
            return route.fulfill(body=retire, content_type="application/javascript")
        return route.fulfill(body="<title>Draft</title>", content_type="text/html")
    context.route("**/*", serve)
    page.goto(old)
    page.evaluate("localStorage.setItem('draft', 'keep')")
    page.evaluate("async()=>{const r=await navigator.serviceWorker.register('sw.js');await navigator.serviceWorker.ready}")
    page.wait_for_function("async()=>!(await navigator.serviceWorker.getRegistration())", timeout=10000)
    assert page.url == old and page.title() == "Draft"
    context.close()

    context = browser.new_context(is_mobile=True, has_touch=True, service_workers="block")
    page = context.new_page()
    sent = []
    def site(route):
        url = route.request.url
        if url == old + "hub/devices":
            return route.fulfill(json=[])
        if url == old + "hub/pair":
            sent.append(route.request.post_data_json["code"])
            return route.fulfill(status=204)
        assert url.startswith(new), url
        name = url[len(new):].split("?")[0] or "index.html"
        return route.fulfill(path=dist / name)
    context.route("**/*", site)
    page.goto(new)
    form = page.locator(".phone-hub-link")
    expect(form).to_be_visible()
    for root, code in [(old, "previous"), (new, "current")]:
        form.locator("input").fill(urljoin(root, "#pair=" + code))
        with page.expect_response(old + "hub/pair"):
            form.locator("button").click()
        expect(form.locator("input")).to_be_enabled()
    assert sent == ["previous", "current"]
    browser.close()
print("Verified mobile installation, asset integrity, old worker retirement and both pairing link formats.")
