"""Capture the native window from its first visible frame, never the underlying desktop."""
import argparse
import ctypes
import os
from pathlib import Path
import subprocess
import time

import imageio_ffmpeg
import win32com.client
import win32con
import win32gui
import win32process


def capture(pid, output, duration=30):
    deadline = time.monotonic() + 90
    while time.monotonic() < deadline:
        windows = []

        def match(hwnd, _):
            if (win32process.GetWindowThreadProcessId(hwnd)[1] == pid
                    and win32gui.GetClassName(hwnd) == "Chrome_WidgetWin_1"
                    and win32gui.IsWindowVisible(hwnd) and not win32gui.IsIconic(hwnd)
                    and win32gui.GetClientRect(hwnd)[2] >= 700):
                windows.append(hwnd)

        win32gui.EnumWindows(match, None)
        if windows:
            hwnd = windows[0]
            print("Capturing isolated window", pid, hwnd, flush=True)
            # Graphics capture can stall without frames on some sessions; grab the
            # window's own client rect from the screen while it is raised topmost,
            # so the recording still never shows the underlying desktop.
            flags = win32con.SWP_NOACTIVATE | win32con.SWP_NOMOVE | win32con.SWP_NOSIZE
            win32gui.SetWindowPos(hwnd, win32con.HWND_TOPMOST, 0, 0, 0, 0, flags)
            try:
                time.sleep(.8)
                x, y = win32gui.ClientToScreen(hwnd, (0, 0))
                _, _, width, height = win32gui.GetClientRect(hwnd)
                result = subprocess.run(
                    [imageio_ffmpeg.get_ffmpeg_exe(), "-hide_banner", "-loglevel", "error",
                     "-n", "-t", str(duration), "-f", "gdigrab", "-framerate", "30",
                     "-offset_x", str(x), "-offset_y", str(y), "-video_size", f"{width}x{height}",
                     "-i", "desktop", "-c:v", "libx264", "-threads", "4",
                     "-pix_fmt", "yuv420p", "-preset", "veryfast", "-movflags", "+faststart",
                     str(output)],
                    capture_output=True, timeout=duration + 25)
                if result.returncode or output.stat().st_size < 1000:
                    raise RuntimeError("Desktop capture failed")
            finally:
                win32gui.SetWindowPos(hwnd, win32con.HWND_NOTOPMOST, 0, 0, 0, 0, flags)
            return
        time.sleep(.015)
    raise TimeoutError("No visible desktop window for the isolated app")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("root", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--packaged", action="store_true")
    args = parser.parse_args()
    root = args.root.resolve()
    if args.packaged:
        from preview import ROOT, same_path, EXE
        if root != ROOT or args.output.exists():
            raise ValueError("Expected a new recording of the packaged rehearsal")
        ctypes.windll.user32.SetProcessDpiAwarenessContext(-4)
        pid = int(input())
        import win32api
        handle = win32api.OpenProcess(0x1000, False, pid)
        path = ctypes.create_unicode_buffer(32768)
        size = ctypes.c_uint(len(path))
        if not ctypes.windll.kernel32.QueryFullProcessImageNameW(
                ctypes.c_void_p(int(handle)), 0, path, ctypes.byref(size)) or not same_path(path.value, EXE):
            raise ValueError("Not the rehearsal executable")
        capture(pid, args.output, 12)
        raise SystemExit(0)
    if not root.is_relative_to(Path(os.environ["TEMP"]).resolve() / "opencode") or not (
            root.name.startswith("bean-") or root.parent.name.startswith("bean-devices-") and root.name.startswith("book")):
        raise ValueError("Expected an isolated desktop fixture")
    ctypes.windll.user32.SetProcessDpiAwarenessContext(-4)
    wmi = win32com.client.GetObject("winmgmts:")
    known = set()
    entry = str(root / "out" / "main" / "index.js").casefold()
    deadline = time.monotonic() + 120
    while time.monotonic() < deadline:
        visible = set()
        def collect(hwnd, _):
            if win32gui.IsWindowVisible(hwnd) and win32gui.GetClassName(hwnd) == "Chrome_WidgetWin_1":
                visible.add(win32process.GetWindowThreadProcessId(hwnd)[1])
        win32gui.EnumWindows(collect, None)
        target = next((item for pid in visible - known
                       for item in wmi.ExecQuery(f"SELECT ProcessId,CommandLine FROM Win32_Process WHERE ProcessId={pid} AND Name='electron.exe'")
                       if entry in (item.CommandLine or "").replace("/", "\\").casefold()
                       and "--type=" not in item.CommandLine), None)
        known.update(visible)
        if target:
            capture(target.ProcessId, args.output)
            break
        time.sleep(.015)
    else:
        raise TimeoutError("No isolated desktop process")
