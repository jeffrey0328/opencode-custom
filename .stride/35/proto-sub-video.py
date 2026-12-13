"""Record the subagent flow of the fourth-draft prototype as MP4: open, expand/collapse, open a running one, interrupt, failed one, back."""
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from shutil import which

import imageio_ffmpeg
from playwright.sync_api import sync_playwright

out = Path(sys.argv[1])
tmp = Path(tempfile.mkdtemp(prefix="bean35-subvideo-"))
with sync_playwright() as p:
    edge = Path("C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe")
    browser = p.chromium.launch(executable_path=str(edge) if edge.exists() else which("chromium"))
    context = browser.new_context(viewport={"width": 1420, "height": 960}, record_video_dir=str(tmp),
                                  record_video_size={"width": 1420, "height": 960})
    page = context.new_page()
    page.goto((Path(__file__).parent.parent / "28" / "desktop.html").as_uri())
    page.click("[data-view=next]")
    page.evaluate("document.body.classList.add('wideview');document.querySelector('[data-do=zoom]').textContent='适应窗口'")
    page.evaluate("window.dispatchEvent(new Event('resize'))")
    steps = [
        ('[data-do="preview:subagent"]:visible', 1800),
        ('[data-do="subtoggle"]', 1400),
        ('[data-do="subtoggle"]', 1400),
        ('.subrow[data-do="subopen:0"]', 1800),
        ('.subbar [data-do="substop"], [data-do="substop:0"]', 1800),
        ('.subbar [data-do="subback"]', 1400),
        ('.subrow[data-do="subopen:3"]', 1800),
        ('.subbar [data-do="subback"]', 1800),
    ]
    page.wait_for_timeout(900)
    for selector, wait in steps:
        page.locator(selector).first.click()
        page.wait_for_timeout(wait)
    context.close()
    browser.close()
webm = next(tmp.glob("*.webm"))
subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), "-hide_banner", "-loglevel", "error", "-y", "-i", str(webm),
                "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(out)], check=True)
shutil.rmtree(tmp, ignore_errors=True)
print(out, out.stat().st_size)
