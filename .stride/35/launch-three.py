"""Launch an unpacked build in three isolated homes and time the splash reveal.

Each run gets its own home and its own window spot, and the previous instance is killed first, so a
covered window can never freeze the page and look like a splash that never goes away. Reveal is read
from UI Automation: the sidebar's new-session and extensions entries exist only after the app shows.
"""
import ctypes
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import win32con
import win32gui
import win32process
from PIL import ImageGrab

sys.path.insert(0, str(Path(__file__).resolve().parent))
from window_ui import read_window  # noqa: E402

EXE = Path(sys.argv[1]).resolve()
OUT = Path(sys.argv[2]).resolve()
RUNS = 3
REVEAL = ("新对话", "拓展", "New chat", "Extensions")


def clean_environment(home):
    env = {key: os.environ[key] for key in (
        "SystemRoot", "WINDIR", "COMSPEC", "PATHEXT", "NUMBER_OF_PROCESSORS",
        "PROCESSOR_ARCHITECTURE", "PROCESSOR_IDENTIFIER", "PROCESSOR_LEVEL", "PROCESSOR_REVISION")
        if key in os.environ}
    env["PATH"] = str(Path(env["SystemRoot"]) / "System32")
    env.update({
        "HOME": str(home), "USERPROFILE": str(home), "APPDATA": str(home / "roaming"),
        "LOCALAPPDATA": str(home / "local"), "TEMP": str(home / "temp"), "TMP": str(home / "temp"),
        "ProgramData": str(home / "programdata"),
        "XDG_STATE_HOME": str(home / "state"), "XDG_DATA_HOME": str(home / "data"),
        "XDG_CONFIG_HOME": str(home / "config"), "XDG_CACHE_HOME": str(home / "cache"),
        "OPENCODE_DESKTOP_TEST_ROOT": str(home),
        "OPENCODE_DISABLE_PROJECT_CONFIG": "1",
    })
    return env


def window_of(pid):
    found = []

    def match(hwnd, _):
        if not win32gui.IsWindowVisible(hwnd) or win32gui.GetClassName(hwnd) != "Chrome_WidgetWin_1":
            return
        if win32process.GetWindowThreadProcessId(hwnd)[1] == pid:
            found.append(hwnd)

    win32gui.EnumWindows(match, None)
    return found[0] if found else None


def names(hwnd):
    return [node["name"] for node in read_window(hwnd, limit=400) if node["name"] and not node["offscreen"]]


def main():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    ctypes.windll.user32.SetProcessDpiAwarenessContext(-4)
    OUT.mkdir(parents=True, exist_ok=True)
    report = {"exe": str(EXE), "runs": []}

    for run in range(1, RUNS + 1):
        home = Path(tempfile.mkdtemp(prefix=f"bean35-fix{run}-", dir="C:\\"))
        for part in ("desktop", "project", "temp"):
            (home / part).mkdir()
        # Onboarding complete, no project: the zero-project Home path this fix touches.
        (home / "desktop" / "opencode.settings").write_text(json.dumps({
            "firstLaunchOnboardingComplete": True, "keepServiceRunning": True,
            "backgroundNoticeShown": True, "windowIds": ["blackbean"],
        }), encoding="utf-8")
        (home / "desktop" / "window-state-blackbean.json").write_text(
            json.dumps({"x": 1320, "y": 300, "width": 1160, "height": 800}), encoding="utf-8")

        child = subprocess.Popen([str(EXE), "--force-renderer-accessibility"], cwd=str(home),
                                 env=clean_environment(home), stdin=subprocess.DEVNULL,
                                 stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        started = time.monotonic()
        entry = {"run": run, "home": str(home), "pid": child.pid}
        try:
            hwnd = None
            while hwnd is None and time.monotonic() - started < 15:
                hwnd = window_of(child.pid)
                if hwnd is None:
                    time.sleep(0.02)
            if hwnd is None:
                raise RuntimeError("no window")
            win32gui.SetWindowPos(hwnd, win32con.HWND_TOPMOST, 1320, 300, 1160, 800,
                                 win32con.SWP_NOACTIVATE | win32con.SWP_NOMOVE)
            entry["window_seconds"] = round(time.monotonic() - started, 2)
            seen = []
            while time.monotonic() - started < 20:
                current = names(hwnd)
                if any(label in current for label in REVEAL):
                    entry["revealed"] = round(time.monotonic() - started, 2)
                    entry["controls"] = current[:16]
                    shot = OUT / f"run{run}.png"
                    x, y = win32gui.ClientToScreen(hwnd, (0, 0))
                    _, _, width, height = win32gui.GetClientRect(hwnd)
                    ImageGrab.grab(bbox=(x, y, x + width, y + height), all_screens=True).save(shot)
                    entry["screenshot"] = str(shot)
                    break
                if not seen or seen[-1] != current:
                    seen.append(current)
                time.sleep(0.2)
            else:
                entry["revealed"] = None
                entry["controls"] = names(hwnd)[:16]
                shot = OUT / f"run{run}-stuck.png"
                x, y = win32gui.ClientToScreen(hwnd, (0, 0))
                _, _, width, height = win32gui.GetClientRect(hwnd)
                ImageGrab.grab(bbox=(x, y, x + width, y + height), all_screens=True).save(shot)
                entry["screenshot"] = str(shot)
            entry["samples"] = seen[:6]
            win32gui.SetWindowPos(hwnd, win32con.HWND_NOTOPMOST, 0, 0, 0, 0,
                                  win32con.SWP_NOMOVE | win32con.SWP_NOSIZE)
        finally:
            subprocess.run(["taskkill", "/PID", str(child.pid), "/T", "/F"], capture_output=True, text=True)
            deadline = time.monotonic() + 20
            while child.poll() is None and time.monotonic() < deadline:
                time.sleep(0.1)
            report["runs"].append(entry)
            (OUT / "launch.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
            shutil.rmtree(home, ignore_errors=True)
        print(json.dumps(entry, ensure_ascii=False), flush=True)

    revealed = [run.get("revealed") for run in report["runs"]]
    print("revealed:", revealed, flush=True)
    sys.exit(0 if all(value is not None and value <= 20 for value in revealed) else 1)


if __name__ == "__main__":
    main()
