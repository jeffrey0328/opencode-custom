"""Drive the packaged 2.4.10 trial window for the acceptance recording (UI Automation + real cursor)."""
import json
import sys
import time
from pathlib import Path

import win32api
import win32clipboard
import win32con
import win32gui

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import ui_click
from window_ui import read_window

HERE = Path(__file__).resolve().parent
STATE = json.loads((HERE.parent / "preview-align8" / "trial.json").read_text(encoding="utf-8"))
PID = STATE["desktop"]["pid"]
HWND = ui_click.main_window(PID)
START = time.monotonic()


def stamp(text):
    print(f"T+{time.monotonic() - START:.1f}s {text}", flush=True)


def hold(seconds):
    time.sleep(seconds)


def nodes():
    return read_window(HWND)


def screen_center(node):
    x, y, w, h = node["rect"]
    return x + w // 2, y + h // 2


def click_node(node):
    cx, cy = screen_center(node)
    win32api.SetCursorPos((cx, cy))
    time.sleep(0.25)
    ui_click._click_node(HWND, PID, node)
    time.sleep(0.5)


def click_label(label, role="button"):
    click_node(ui_click.locate(HWND, label, role))


def click_contains(sub, role=None):
    for node in nodes():
        if sub in (node["name"] or "") and (not role or node["role"] == role) and node["enabled"] and not node["offscreen"] and node["rect"]:
            click_node(node)
            return True
    raise RuntimeError(f"not found: {sub}")


def click_row_add(provider):
    target = next(n for n in nodes() if n["name"] == provider and n["rect"])
    ty = target["rect"][1]
    button = next(n for n in nodes() if n["name"] == "添加" and n["role"] == "button" and n["rect"] and abs(n["rect"][1] - ty) < 24)
    click_node(button)


def paste(text):
    win32clipboard.OpenClipboard()
    win32clipboard.EmptyClipboard()
    win32clipboard.SetClipboardData(win32con.CF_UNICODETEXT, text)
    win32clipboard.CloseClipboard()
    win32api.keybd_event(0x11, 0, 0, 0)  # Ctrl
    win32api.keybd_event(0x56, 0, 0, 0)  # V
    win32api.keybd_event(0x56, 0, 2, 0)
    win32api.keybd_event(0x11, 0, 2, 0)
    time.sleep(0.6)


def foreground():
    win32api.keybd_event(0x12, 0, 0, 0)
    win32api.keybd_event(0x12, 0, 2, 0)
    win32gui.SetForegroundWindow(HWND)


foreground()
ui_click.dismiss_notices(HWND, PID)
for _ in range(2):
    win32api.keybd_event(0x1B, 0, 0, 0)
    win32api.keybd_event(0x1B, 0, 2, 0)
    time.sleep(0.4)
try:
    click_contains("黑豆试用 · 问题与权限", role="button")
except RuntimeError:
    pass
stamp("start: request cards")
hold(3.0)

stamp("expand permission card")
click_label("展开权限请求")
hold(2.6)

stamp("back to question card")
click_contains("展开问题")
hold(2.0)

stamp("home")
click_label("首页")
hold(2.6)

stamp("open settings")
click_label("更多")
hold(0.6)
click_label("设置", role="menuitem")
hold(1.0)
click_contains("提供商与模型")
hold(0.8)
click_label("添加提供商")
hold(1.0)

stamp("preset form: Anthropic")
try:
    click_contains("搜索提供商")
except RuntimeError:
    click_contains("搜索")
paste("Anthropic")
hold(0.8)
click_row_add("Anthropic")
hold(2.6)

stamp("custom provider form")
click_label("自定义")
hold(2.4)

stamp("close settings")
try:
    click_label("关闭设置")
except RuntimeError:
    click_label("关闭")
hold(1.0)

stamp("open the trial conversation")
click_contains("黑豆试用 · 问题与权限", role="button")
hold(1.2)

stamp("open workspace")
try:
    click_label("切换工作区")
    hold(1.0)
    try:
        click_label("网页")
    except RuntimeError:
        pass
    hold(3.0)
except RuntimeError as exc:
    stamp(f"workspace skipped: {exc}")

stamp("back home")
click_label("首页")
hold(3.0)
stamp("done")
