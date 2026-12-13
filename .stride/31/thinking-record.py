"""Stride browser recording plus an actual pointer right-click for the model flyout."""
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
        if step.get("action") != "right_click":
            await original(page, [step], pointer)
            continue
        await pointer._approach(page.locator(step["selector"]), "click")
        await page.wait_for_timeout(capture.DWELL_BEFORE_CLICK_MS)
        await page.evaluate(capture.CLICK_PULSE, {"x": round(pointer.x, 1), "y": round(pointer.y, 1)})
        await page.mouse.click(pointer.x, pointer.y, button="right", delay=70)
        await page.wait_for_timeout(capture.PAUSE_AFTER_ACTION_MS)

capture.run_steps = run_steps
capture.main()
