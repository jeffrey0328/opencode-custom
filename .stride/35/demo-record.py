"""Record one continuous操作 demo of the packaged rehearsal window (never the user's trial).

Home input and send, a two-card session answered by real clicks, right workspace
tab -> overlay -> dock round trip, settings/providers/custom form, devices, home.
"""
import ctypes
import json
import subprocess
import threading
import time
from pathlib import Path

import win32gui as g

from preview import ROOT, check_service, checked_build, create_requests, process, start_isolated
import importlib.util

_spec = importlib.util.spec_from_file_location("record_startup_mod", Path(__file__).parent / "record-startup.py")
_mod = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_mod)
capture = _mod.capture
from ui_click import click, locate, main_window, dismiss_notices, _click_node
from window_ui import read_window

ctypes.windll.user32.SetProcessDpiAwarenessContext(-4)
OUT = ROOT / "desktop.mp4"
DURATION = 120
EN = {"首页": "Home", "网页": "Web", "文件": "Files", "在独立标签页打开": "Open in independent tab",
      "在右侧并排显示": "Show in the side panel", "返回对话": "Back to conversation", "更多": "More",
      "设置": "Settings", "提供商与模型": "Providers & models", "添加提供商": "Add provider",
      "自定义": "Custom", "设备与连接": "Devices & connections", "进展": "Progress", "提交": "Submit",
      "允许一次": "Allow once", "确认": "Confirm", "新页面": "New tab"}


def main():
    build = checked_build()
    rec = ROOT / "rehearsal.json"
    state = json.loads(rec.read_text(encoding="utf-8")) if rec.exists() else None
    if not state or not process(state["desktop"]["pid"]):
        state, _ = start_isolated(build, ROOT / "demo-instance.json", "bean35-demo-")
        time.sleep(3)
    registration, _ = check_service(state, build)
    home = Path(state["home"])
    pid = state["desktop"]["pid"]
    hwnd = main_window(pid)
    dismiss_notices(hwnd, pid)
    for _ in range(3):
        g.PostMessage(hwnd, 0x0100, 0x1B, 0)
        time.sleep(.4)
    video = threading.Thread(target=capture, args=(pid, OUT, DURATION), daemon=True)
    if OUT.exists():
        OUT.unlink()
    video.start()
    time.sleep(2)

    def names():
        return [(n["role"], n["name"]) for n in read_window(hwnd) if n["name"] and not n["offscreen"]]

    def act(label, role="button", wait=1.0):
        for name in (label, EN.get(label, label)):
            try:
                click(hwnd, pid, name, role)
                time.sleep(wait)
                return True
            except Exception:
                continue
        print("skip", label, flush=True)
        return False

    def coord(x, y, wait=1.0):
        ox, oy = g.ClientToScreen(hwnd, (0, 0))
        _click_node(hwnd, pid, {"rect": (ox + x - 11, oy + y - 11, 22, 22)})
        time.sleep(wait)

    def split_icon():
        for name in ("切换工作区", "Toggle workspace"):
            try:
                click(hwnd, pid, name, "button")
                time.sleep(1.2)
                return
            except Exception:
                continue
        ox, oy = g.ClientToScreen(hwnd, (0, 0))
        top = [n for n in read_window(hwnd) if n["role"] == "button" and n["rect"] and n["rect"][1] < oy + 70]
        unnamed = [n for n in top if not n["name"] and n["rect"][0] > ox + 1080]
        _click_node(hwnd, pid, unnamed[0] if unnamed else {"rect": (ox + 1107, oy + 22, 22, 22)})
        time.sleep(1.2)

    # 1 home: type and send
    act("首页", wait=1.2)
    try:
        box = locate(hwnd, "提示词", "textbox", timeout=3)
        _click_node(hwnd, pid, box)
        time.sleep(.4)
        for ch in "试用首页直接发起对话":
            g.PostMessage(hwnd, 0x0102, ord(ch), 0)
            time.sleep(.05)
    except Exception as exc:
        print("skip type", str(exc)[:60], flush=True)
    act("发送", wait=2.0)

    # 2 two-card session answered by clicks
    ids = create_requests(registration, home, f"演示 · 双卡 · {time.strftime('%H%M%S')}")
    time.sleep(1.2)
    title = [n for r, n in names() if r == "button" and n.startswith("演示 · 双卡")]
    if title:
        row = locate(hwnd, title[0], "button", count=2)[0] if len([1 for r, n in names() if n == title[0]]) > 1 else locate(hwnd, title[0], "button")
        _click_node(hwnd, pid, row)
        time.sleep(1.2)
    act("进展", "option", wait=.6)
    act("提交", wait=1.5)
    act("允许一次", "radio", wait=.6)
    act("确认", wait=1.5)

    # 3 workspace tab -> overlay -> dock
    split_icon()
    act("网页", wait=1.2)
    act("在独立标签页打开", wait=1.2)
    act("在右侧并排显示", wait=1.2)
    act("返回对话", wait=1.0)

    # 4 settings / providers / custom / devices
    act("更多")
    act("设置", "menuitem", wait=1.2)
    act("提供商与模型", "tab", wait=1.0)
    act("添加提供商", wait=1.0)
    act("自定义", wait=1.0)
    g.PostMessage(hwnd, 0x0100, 0x1B, 0)
    time.sleep(.6)
    g.PostMessage(hwnd, 0x0100, 0x1B, 0)
    time.sleep(.6)
    act("更多")
    act("设置", "menuitem", wait=1.0)
    act("设备与连接", "tab", wait=1.2)
    coord(1069, 101, .8)

    # 5 back home
    act("首页", wait=1.5)
    video.join(timeout=DURATION + 30)
    if not OUT.exists() or OUT.stat().st_size < 1000:
        raise RuntimeError("演示录像失败")
    print("demo recorded", OUT, OUT.stat().st_size, flush=True)
    for key in ("desktop", "service"):
        cur = process(state[key]["pid"])
        if cur:
            subprocess.run(["taskkill", "/PID", str(state[key]["pid"]), "/T", "/F"], capture_output=True)


if __name__ == "__main__":
    main()