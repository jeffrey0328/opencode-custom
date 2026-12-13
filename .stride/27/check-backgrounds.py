from pathlib import Path
from shutil import which
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as p:
    edge = Path("C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe")
    browser = p.chromium.launch(executable_path=str(edge) if edge.exists() else which("chromium"))
    page = browser.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(Path(__file__).with_name("backgrounds.html").as_uri())
    page.clock.install()
    for width, height in [(320, 740), (390, 844), (1366, 768), (2500, 1440)]:
        page.set_viewport_size({"width": width, "height": height})
        page.click('[data-view="phone"]' if width < 760 else '[data-view="both"]')
        page.click('[data-action="home"]')
        assert page.evaluate("Array.from(document.images).every(i=>i.naturalWidth && (!i.clientWidth || (i.naturalWidth===i.clientWidth && i.naturalHeight===i.clientHeight)))")
        home = page.locator("main").screenshot()
        distinct = set()
        for bg in ["match", "pearl", "black"]:
            page.click(f'[data-bg="{bg}"]')
            page.click('[data-action="start"]')
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
            distinct.add(page.locator("main").screenshot())
            page.click('[data-action="play"]')
            assert page.evaluate("""Array.from(document.querySelectorAll('.device .half')).every(
                el=>el.getAnimations()[0].effect.getTiming().duration===680)""")
            page.clock.fast_forward(2100)
            expect(page.locator(".phone .veil")).to_be_hidden()
            assert page.locator("main").screenshot() == home
        assert len(distinct) == 3
    page.emulate_media(reduced_motion="reduce")
    page.click('[data-action="tour"]')
    assert page.evaluate("document.querySelector('.phone .half').getAnimations().length===0")
    page.click('[data-bg="black"]')
    page.clock.fast_forward(5000)
    expect(page.locator('body')).to_have_class('black')
    expect(page.locator('.desktop .veil')).to_be_hidden()
    assert not errors, errors
    browser.close()
