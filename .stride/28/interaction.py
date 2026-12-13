"""Record selection, quotation and the two context menus in the desktop prototype."""
import sys
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0,sys.argv[1])
import capture_browser

async def demo(page,steps,pointer):
    async def click(selector,button="left"):
        box=await page.locator(selector).bounding_box()
        await pointer.glide_to(box["x"]+box["width"]/2,box["y"]+box["height"]/2)
        await page.mouse.click(pointer.x,pointer.y,button=button)
        await page.wait_for_timeout(950)

    await click(".recent [data-do='chat:0']")
    box=await page.locator(".answer div").evaluate("""el=>{
        const range=document.createRange()
        range.setStart(el.firstChild,0)
        range.setEnd(el.firstChild,9)
        return range.getBoundingClientRect().toJSON()
    }""")
    await pointer.glide_to(box["x"]+1,box["y"]+box["height"]/2)
    await page.mouse.down()
    for i in range(1,28):
        pointer.x=box["x"]+1+i*(box["width"]-2)/27
        await page.mouse.move(pointer.x,pointer.y)
        await pointer.show()
        await page.wait_for_timeout(24)
    await page.mouse.up()
    await page.wait_for_timeout(950)
    await click("#quoteAction")
    await page.fill(".compose textarea","保留这个动效。")
    await page.wait_for_timeout(800)
    await click(".send")
    await click(".history [data-do='chat:1']","right")
    await click("[data-do='pin:1']")
    await click(".history [data-do='chat:1']","right")
    await click("[data-do^='movePin:']")
    await click("[data-do='fold:1']","right")
    await click("[data-do='pinProject:1']")
    await click("[data-do='fold:1']","right")
    await page.keyboard.press("Escape")
    await click("[data-do=home]")

capture_browser.run_steps=demo
args=SimpleNamespace(kind="video",url=sys.argv[2],size={"width":1440,"height":1000},settle_ms=850,hold_ms=1200)
capture_browser.capture(args,Path(__file__).with_name("interaction.mp4"),[])
