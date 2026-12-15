"""Watch one packaged trial window from launch to its first content, with screenshots and the app log."""
import argparse
import ctypes
import json
import os
import subprocess
import sys
import time
from pathlib import Path

import win32con
import win32gui
from PIL import ImageGrab

from window_ui import read_window


def capture(hwnd, output):
    left, top, right, bottom = win32gui.GetWindowRect(hwnd)
    _, _, width, height = win32gui.GetClientRect(hwnd)
    win32gui.SetWindowPos(hwnd, win32con.HWND_TOPMOST, 0, 0,
                          right - left + 1286 - width, bottom - top + 852 - height,
                          win32con.SWP_NOACTIVATE | win32con.SWP_NOMOVE)
    try:
        time.sleep(0.4)
        x, y = win32gui.ClientToScreen(hwnd, (0, 0))
        _, _, width, height = win32gui.GetClientRect(hwnd)
        output.parent.mkdir(parents=True, exist_ok=True)
        ImageGrab.grab(bbox=(x, y, x + width, y + height), all_screens=True).save(output)
        return output
    finally:
        win32gui.SetWindowPos(hwnd, win32con.HWND_NOTOPMOST, 0, 0, 0, 0,
                              win32con.SWP_NOACTIVATE | win32con.SWP_NOMOVE | win32con.SWP_NOSIZE)


def names(hwnd):
    return [node["name"] for node in read_window(hwnd) if node["name"] and not node["offscreen"]]


def main():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser()
    parser.add_argument("slot")
    parser.add_argument("output", type=Path)
    parser.add_argument("--wait", type=float, default=60)
    args = parser.parse_args()
    ctypes.windll.user32.SetProcessDpiAwarenessContext(-4)
    os.environ["BEAN35_BUILD_SLOT"] = args.slot

    import preview
    from rehearse import window

    build = preview.checked_build()
    OUTPUT = args.output.resolve()
    import tempfile
    base = Path(os.environ.get("BEAN35_TRIAL_DRIVE", "D:\\"))
    home = Path(tempfile.mkdtemp(prefix="bean35-watch-", dir=base))
    for part in ("desktop", "project", "temp"):
        (home / part).mkdir()
    (home / "desktop" / "opencode.settings").write_text(json.dumps({
        "firstLaunchOnboardingComplete": True, "keepServiceRunning": True,
        "backgroundNoticeShown": True, "windowIds": ["blackbean"],
    }), encoding="utf-8")
    (home / "desktop" / "window-state-blackbean.json").write_text(
        json.dumps({"x": 120, "y": 80, "width": 1286, "height": 852}), encoding="utf-8")

    OUTPUT.mkdir(parents=True, exist_ok=True)
    stream = (OUTPUT / "stderr.log").open("wb")
    started = time.monotonic()
    child = subprocess.Popen([str(preview.EXE), "--force-renderer-accessibility"], cwd=str(home),
                             env=preview.clean_environment(home), stdin=subprocess.DEVNULL,
                             stdout=stream, stderr=subprocess.STDOUT)
    state = {"home": str(home), "desktop": preview.process(child.pid)}
    print("slot", args.slot, "version", build["version"], "home", home, "pid", child.pid, flush=True)

    hwnd = None
    shots = [(1.5, "1s"), (5, "5s"), (12, "12s"), (33, "33s")]
    events = []
    revealed_at = None
    try:
        deadline = started + args.wait
        next_shot = 0
        while time.monotonic() < deadline:
            if child.poll() is not None:
                events.append(("exited", child.poll()))
                break
            if hwnd is None:
                try:
                    hwnd = window(state)
                except Exception:  # noqa: BLE001 - the window is still appearing
                    time.sleep(0.05)
                    continue
            elapsed = time.monotonic() - started
            while next_shot < len(shots) and elapsed >= shots[next_shot][0]:
                try:
                    name = f"frame-{shots[next_shot][1]}.png"
                    capture(hwnd, OUTPUT / name)
                    found = names(hwnd)
                    events.append((shots[next_shot][1], len(found), found[:8]))
                    print(f"{shots[next_shot][1]}: {len(found)} nodes {found[:8]}", flush=True)
                except Exception as error:  # noqa: BLE001 - diagnostic script
                    print("capture failed", shots[next_shot][1], repr(error), flush=True)
                next_shot += 1
            try:
                found = names(hwnd)
            except Exception:  # noqa: BLE001 - the renderer is still starting
                found = []
            if any("新对话" in name for name in found):
                revealed_at = round(elapsed, 2)
                capture(hwnd, OUTPUT / "reveal.png")
                print(f"revealed after {revealed_at}s {found[:6]}", flush=True)
                break
            time.sleep(0.2)

        desktop_log = Path(state["home"]) / "desktop" / "logs"
        latest = max(desktop_log.iterdir(), key=lambda item: item.stat().st_mtime)
        log = (latest / "main.log").read_text(encoding="utf-8", errors="replace")
        print("--- main.log tail ---", flush=True)
        print(log[-3000:], flush=True)
        (OUTPUT / "watch.json").write_text(json.dumps({
            "slot": args.slot, "home": str(home), "revealed_at": revealed_at, "events": events,
        }, ensure_ascii=False, indent=2), encoding="utf-8")
        if revealed_at is None:
            print("NOT REVEALED within", args.wait, "s", flush=True)
    finally:
        subprocess.run(["taskkill", "/PID", str(child.pid), "/T", "/F"], capture_output=True, text=True)
        stream.close()


if __name__ == "__main__":
    main()
