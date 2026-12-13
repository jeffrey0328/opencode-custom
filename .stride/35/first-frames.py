"""Screenshot the trial window's first frames, before the application graph paints."""
import ctypes
import json
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import win32con
import win32gui
from PIL import ImageGrab


def grab(hwnd, output):
    x, y = win32gui.ClientToScreen(hwnd, (0, 0))
    _, _, width, height = win32gui.GetClientRect(hwnd)
    output.parent.mkdir(parents=True, exist_ok=True)
    ImageGrab.grab(bbox=(x, y, x + width, y + height), all_screens=True).save(output)


def main():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    ctypes.windll.user32.SetProcessDpiAwarenessContext(-4)
    os.environ["BEAN35_BUILD_SLOT"] = "preview-diag"
    import preview
    from rehearse import window

    preview.checked_build()
    home = Path(tempfile.mkdtemp(prefix="bean35-first-", dir="D:\\"))
    for part in ("desktop", "project", "temp"):
        (home / part).mkdir()
    (home / "desktop" / "opencode.settings").write_text(json.dumps({
        "firstLaunchOnboardingComplete": True, "keepServiceRunning": True,
        "backgroundNoticeShown": True, "windowIds": ["blackbean"],
    }), encoding="utf-8")
    (home / "desktop" / "window-state-blackbean.json").write_text(
        json.dumps({"x": 120, "y": 80, "width": 1286, "height": 852}), encoding="utf-8")
    output = Path(__file__).resolve().parent / "preview-diag" / "first"
    output.mkdir(parents=True, exist_ok=True)
    child = subprocess.Popen([str(preview.EXE), "--force-renderer-accessibility"], cwd=str(home),
                             env=preview.clean_environment(home), stdin=subprocess.DEVNULL,
                             stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    state = {"home": str(home), "desktop": preview.process(child.pid)}
    try:
        started = time.monotonic()
        hwnd = None
        while hwnd is None and time.monotonic() - started < 10:
            try:
                hwnd = window(state)
            except Exception:  # noqa: BLE001 - the window is still appearing
                time.sleep(0.01)
        print("window after", round(time.monotonic() - started, 2), "s", flush=True)
        win32gui.SetWindowPos(hwnd, win32con.HWND_TOPMOST, 0, 0, 0, 0,
                              win32con.SWP_NOACTIVATE | win32con.SWP_NOMOVE | win32con.SWP_NOSIZE)
        for at in (0.2, 0.5, 0.9, 1.4):
            while time.monotonic() - started < at:
                time.sleep(0.01)
            name = output / f"before-{str(at).replace('.', '_')}.png"
            grab(hwnd, name)
            print("grabbed", name, round(time.monotonic() - started, 2), flush=True)
        time.sleep(0.5)
    finally:
        subprocess.run(["taskkill", "/PID", str(child.pid), "/T", "/F"], capture_output=True, text=True)


if __name__ == "__main__":
    main()
