"""Minimal packaged-trial recording: request-card switching and home (proven UIA paths)."""
import json
import sys
import time
from pathlib import Path

import win32api
import win32gui

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import ui_click

HERE = Path(__file__).resolve().parent
STATE = json.loads((HERE.parent / "preview-align8" / "trial.json").read_text(encoding="utf-8"))
PID = STATE["desktop"]["pid"]
HWND = ui_click.main_window(PID)
START = time.monotonic()


def stamp(t):
    print(f"T+{time.monotonic() - START:.1f}s {t}", flush=True)


def click_node(node):
    x, y, w, h = node["rect"]
    win32api.SetCursorPos((x + w // 2, y + h // 2))
    time.sleep(0.3)
    ui_click._click_node(HWND, PID, node)
    time.sleep(0.6)


def click_label(label, role="button"):
    click_node(ui_click.locate(HWND, label, role))


win32api.keybd_event(0x12, 0, 0, 0)
win32api.keybd_event(0x12, 0, 2, 0)
win32gui.SetForegroundWindow(HWND)
ui_click.dismiss_notices(HWND, PID)
try:
    click_label("首页")
    time.sleep(0.8)
except RuntimeError:
    pass
click_label("黑豆试用 · 问题与权限")
time.sleep(1.2)
stamp("start: two pending cards, one expanded")
time.sleep(3.0)

stamp("expand the permission card")
click_label("展开权限请求")
time.sleep(2.6)

stamp("back to the question card")
click_label("展开问题")
time.sleep(2.2)

stamp("home")
click_label("首页")
time.sleep(3.0)
stamp("done")
