"""Use the Stride recorder unchanged except for a real mouse text-drag action."""
import importlib.util
import os
from pathlib import Path

tool = Path(os.environ["USERPROFILE"]) / ".config/opencode/stride-bundle/1.2.30/skills/stride-toolbox/scripts/capture_browser.py"
spec = importlib.util.spec_from_file_location("stride_capture", tool)
capture = importlib.util.module_from_spec(spec)
spec.loader.exec_module(capture)
original = capture.run_steps

async def run_steps(page, steps, pointer=None):
    for step in steps:
        if step.get("action") != "drag_text":
            await original(page, [step], pointer)
            continue
        target = page.locator(step["selector"])
        await target.scroll_into_view_if_needed()
        await pointer.camera.release()
        box = await target.bounding_box()
        y = box["y"] + box["height"] / 2
        await pointer.glide_to(box["x"] + 2, y)
        await page.mouse.down()
        await pointer.glide_to(box["x"] + box["width"] - 2, y)
        await page.mouse.up()
        if not await page.evaluate("window.getSelection().toString().length > 0"):
            raise RuntimeError("The mouse drag selected no assistant text")

capture.run_steps = run_steps
capture.main()
