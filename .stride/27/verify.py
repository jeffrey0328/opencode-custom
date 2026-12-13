from pathlib import Path
from shutil import which
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as p:
    edge = Path("C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe")
    browser = p.chromium.launch(executable_path=str(edge) if edge.exists() else which("chromium"))
    page = browser.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    for width, height in [(390, 844), (1366, 768), (2500, 1440)]:
        page.set_viewport_size({"width": width, "height": height})
        page.emulate_media(reduced_motion="reduce" if width == 2500 else "no-preference")
        page.goto(Path(__file__).with_name("entry.html").as_uri())
        for mode in "abc":
            page.click(f"[data-mode={mode}]")
            page.click("[data-step=start]")
            expect(page.locator(".phone .start")).to_be_visible()
            page.click("[data-step=play]")
            expect(page.locator(".phone .start")).to_be_hidden()
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
            for end in (["phone"] if width < 700 else ["phone", "desktop"]):
                device = page.locator("." + end)
                assert device.evaluate("""d=>{
                  const box=d.getBoundingClientRect()
                  return [...d.querySelectorAll('button')].every(el=>{
                    const r=el.getBoundingClientRect()
                    return r.left>=box.left && r.right<=box.right+1 && r.bottom<=box.bottom-5
                  })
                }"""), (mode, end, width)
                device.locator("[data-open='0']").first.click()
                expect(device.locator(".response")).to_contain_text("鸭川")
                device.locator(".detail [data-home]").click()
                device.locator(".new").first.click()
                device.locator("input").fill("下次去哪里？")
                device.locator("input").press("Enter")
                expect(device.locator(".sent")).to_have_text("下次去哪里？")
                device.locator(".detail [data-home]").click()
                expect(device.locator(".inner")).to_be_visible()
        print(width, "ok")
    assert not errors, errors
    browser.close()
