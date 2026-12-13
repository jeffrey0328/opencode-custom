"""Check a model's flyout and remembered choice in the isolated no-request session."""
from playwright.sync_api import sync_playwright, expect

URL = "http://127.0.0.1:4363/e2e/utils/windows-menu.html?server=http%3A%2F%2F127.0.0.1%3A4363"
with sync_playwright() as p:
    browser = p.chromium.launch(channel="msedge")
    page = browser.new_page(viewport={"width": 1280, "height": 900}, service_workers="block")
    page.goto(URL)
    page.locator("#vertical-tabs-sidebar").get_by_role("button", name="手机和电脑的启动画面", exact=True).click()
    page.locator('[data-action="composer-model"]').click()
    page.get_by_role("option", name="示例供应商 1 个模型").click()
    model = page.get_by_role("option").filter(has_text="示例模型")
    model.click(button="right")
    print(page.locator("body").aria_snapshot())
    page.get_by_role("menuitemradio", name="high", exact=True).click()
    print("AFTER HIGH", page.locator("body").aria_snapshot())
    page.locator('[data-action="composer-model"]').click()
    page.get_by_role("option", name="示例供应商 1 个模型").click()
    page.get_by_role("option").filter(has_text="示例模型").click(button="right")
    expect(page.get_by_role("menuitemradio", name="high", exact=True)).to_be_checked()
    print("High persists in flyout.")
    page.keyboard.press("Escape")
    print("AFTER ESC", page.locator("body").aria_snapshot())
    browser.close()
