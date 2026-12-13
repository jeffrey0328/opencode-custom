"""Save the client area of the disposable rehearsal window as PNG (never the user's trial).

Chromium stops drawing a covered window and PrintWindow misses GPU content, so the
window is raised above others without taking focus, read from the screen, then lowered.
"""
import argparse
import ctypes
import json
import time
from pathlib import Path

import win32con
import win32gui
from PIL import ImageGrab

from preview import EXE, process, same_path
from rehearse import window
from verify import RECORD

SIZE = (1286, 852)


def capture(output):
    state = json.loads(RECORD.read_text(encoding="utf-8"))
    current = process(state["desktop"]["pid"])
    if current != state["desktop"] or not same_path(current["path"], EXE):
        raise RuntimeError("演练进程已变化")
    hwnd = window(state)
    left, top, right, bottom = win32gui.GetWindowRect(hwnd)
    _, _, width, height = win32gui.GetClientRect(hwnd)
    flags = win32con.SWP_NOACTIVATE | win32con.SWP_NOMOVE
    win32gui.SetWindowPos(hwnd, win32con.HWND_TOPMOST, 0, 0,
                          right - left + SIZE[0] - width, bottom - top + SIZE[1] - height, flags)
    try:
        time.sleep(1.2)
        x, y = win32gui.ClientToScreen(hwnd, (0, 0))
        _, _, width, height = win32gui.GetClientRect(hwnd)
        if (width, height) != SIZE:
            raise RuntimeError(f"窗口内容尺寸为 {width}×{height}")
        output.parent.mkdir(parents=True, exist_ok=True)
        ImageGrab.grab(bbox=(x, y, x + width, y + height), all_screens=True).save(output)
    finally:
        win32gui.SetWindowPos(hwnd, win32con.HWND_NOTOPMOST, 0, 0, 0, 0,
                              win32con.SWP_NOACTIVATE | win32con.SWP_NOMOVE | win32con.SWP_NOSIZE)
    print(output, width, height)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("output", type=Path)
    ctypes.windll.user32.SetProcessDpiAwarenessContext(-4)
    capture(parser.parse_args().output)
