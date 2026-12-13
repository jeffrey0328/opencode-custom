from pathlib import Path
from shutil import which
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as p:
    edge = Path("C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe")
    browser = p.chromium.launch(executable_path=str(edge) if edge.exists() else which("chromium"))
    page = browser.new_page()
    for width, height in [(390, 844), (1440, 900)]:
        page.set_viewport_size({"width": width, "height": height})
        results = []
        for filename in ["backgrounds.html", "pearl.html"]:
            page.goto(Path(__file__).with_name(filename).as_uri())
            if filename == "pearl.html":
                expect(page.locator("[data-bg],[data-action=tour]")).to_have_count(0)
            # Equal space for the preview controls keeps the artwork at the same scale.
            page.add_style_tag(content=".controls{height:116px}")
            page.click('[data-action="start"]')
            start = page.locator("main").screenshot()
            page.click('[data-action="play"]')
            motion = page.evaluate("""document.getAnimations().map(a=>[a.effect.getKeyframes(),a.effect.getTiming()])""")
            expect(page.locator(".phone .veil")).to_be_hidden()
            home = page.locator("main").screenshot()
            assert start != home and motion
            results.append((start, motion, home))
        assert results[0] == results[1], width
    browser.close()
