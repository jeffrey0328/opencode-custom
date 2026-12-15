"""Record the deck behaviour on the align9 trial: question card resolves, then the permission card appears."""
import json
import sys
import time
from pathlib import Path

import win32api
import win32gui

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import ui_click
from window_ui import read_window

HERE = Path(__file__).resolve().parent
STATE = json.loads((HERE.parent / "preview-align9" / "trial.json").read_text(encoding="utf-8"))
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
    hits = [n for n in read_window(HWND) if n["name"] == label and (not role or n["role"] == role) and n["enabled"] and not n["offscreen"] and n["rect"]]
    click_node(hits[0])


def click_text(text):
    node = next(n for n in read_window(HWND) if n["name"] == text and n["rect"] and not n["offscreen"])
    click_node(node)


win32api.keybd_event(0x12, 0, 0, 0)
win32api.keybd_event(0x12, 0, 2, 0)
win32gui.SetForegroundWindow(HWND)
ui_click.dismiss_notices(HWND, PID)
click_label("黑豆试用 · 问题与权限")
time.sleep(1.5)
stamp("question card is the front of the deck")
time.sleep(2.5)

click_text("进展")
stamp("answer the question")
time.sleep(0.8)
click_label("提交")
time.sleep(1.5)
stamp("permission card appears after the question is resolved")
time.sleep(3.0)
stamp("done")
