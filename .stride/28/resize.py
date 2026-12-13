"""Use the toolbox camera with pointer drags, keeping both dividers in view."""
from pathlib import Path
from types import SimpleNamespace
import sys

sys.path.insert(0,sys.argv[1])
import capture_browser

async def demo(page,steps,pointer):
    async def point(selector):
        box=await page.locator(selector).bounding_box()
        await pointer.glide_to(box["x"]+box["width"]/2,box["y"]+box["height"]/2)

    async def click(selector):
        await point(selector)
        await page.mouse.click(pointer.x,pointer.y)
        await page.wait_for_timeout(650)

    async def drag(edge,dx):
        await point(f'[data-edge="{edge}"]')
        await page.mouse.down()
        x,y=pointer.x,pointer.y
        for i in range(1,35):
            pointer.x=x+dx*i/34
            await page.mouse.move(pointer.x,y)
            await pointer.show()
            await page.wait_for_timeout(20)
        await page.mouse.up()
        await page.wait_for_timeout(520)

    await click("[data-do=tools]")
    await page.wait_for_timeout(650)
    await click(".side [data-do='panel:web']")
    await drag("left",86)
    await drag("left",-112)
    await drag("right",-125)
    await drag("right",74)
    await click("[data-do=tools]")
    await click("[data-do=tools]")
    await click(".side [data-do='panel:terminal']")
    await click(".side [data-do='panel:review']")
    await click("[data-do=sideAdd]")
    await click(".popover [data-do='panel:palette']")
    await click(".side [data-do='swatch:2']")
    await click(".side [data-do='panel:web']")
    await click(".projectChoice")
    await click("[data-do='create:1']")
    await click("[data-do=tools]")
    await click(".side [data-do='panel:terminal']")
    await click(".projectChoice")
    await click("[data-do='create:0']")
    await click("[data-do=closePanel]")
    await click("[data-do=tools]")
    await click("[data-do=more]")

capture_browser.run_steps=demo
args=SimpleNamespace(kind="video",url=sys.argv[2],size={"width":1440,"height":1000},settle_ms=700,hold_ms=950)
capture_browser.capture(args,Path(__file__).with_name("resize.mp4"),[])
