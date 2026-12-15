"""Targeted round-2 proofs: picker return, right-side dock round trip, devices tab."""
import ctypes
import json
import time

import win32gui as g

from preview import ROOT, check_service, checked_build, process
from ui_click import click, locate, main_window, dismiss_notices, _click_node
from window_ui import read_window
import shot

ctypes.windll.user32.SetProcessDpiAwarenessContext(-4)
OUT = ROOT / "round2"
shot.RECORD = ROOT / "rehearsal.json"


def main():
    state = json.loads((ROOT / "rehearsal.json").read_text(encoding="utf-8"))
    check_service(state, checked_build())
    pid = state["desktop"]["pid"]
    hwnd = main_window(pid)
    dismiss_notices(hwnd, pid)
    for _ in range(3):
        g.PostMessage(hwnd, 0x0100, 0x1B, 0)
        time.sleep(.5)

    def names():
        return [(n["role"], n["name"]) for n in read_window(hwnd) if n["name"] and not n["offscreen"]]

    def act(label, role="button", wait=1.0):
        click(hwnd, pid, label, role)
        time.sleep(wait)

    def snap(name):
        shot.capture(OUT / f"r3-{name}.png")

    # picker -> add -> close -> picker still there (return contract)
    act("Big Pickle 免费")
    assert any(n == "选择模型" for _, n in names()), "picker not open"
    act("添加提供商")
    assert any(n == "添加提供商" for r, n in names() if r == "dialog"), "add dialog not open"
    g.PostMessage(hwnd, 0x0100, 0x1B, 0)
    time.sleep(.8)
    assert any(n == "选择模型" for _, n in names()), "picker did not return after closing add"
    snap("picker-return")
    g.PostMessage(hwnd, 0x0100, 0x1B, 0)
    time.sleep(.6)

    # chat -> right panel -> web tab -> overlay -> dock back -> right panel keeps tab
    row = locate(hwnd, "演练 · form · once · 052410", "button", count=2)[0]
    _click_node(hwnd, pid, row)
    time.sleep(1.5)
    ox, oy = g.ClientToScreen(hwnd, (0, 0))
    top = [n for n in read_window(hwnd) if n["role"] == "button" and n["rect"] and n["rect"][1] < 70]
    print("topbar", [(n["name"], n["rect"]) for n in top], flush=True)
    split = [n for n in top if not n["name"] and n["rect"][0] > ox + 1080]
    _click_node(hwnd, pid, split[0] if split else {"rect": (ox + 1107, oy + 22, 22, 22)})
    time.sleep(1.2)
    assert any(n == "工作区工具" for r, n in names() if r == "navigation"), "right panel not open"
    snap("side-open")
    act("网页", wait=1.2)
    act("在独立标签页打开", wait=1.2)
    assert any(n == "返回对话" for _, n in names()), "overlay not open"
    act("在右侧并排显示", wait=1.2)
    ns = names()
    assert any(n == "工作区工具" for r, n in ns if r == "navigation"), "dock did not restore right panel"
    assert not any(n == "返回对话" for _, n in ns), "overlay still open after dock"
    snap("dock-back")

    # devices tab
    act("更多")
    act("设置", "menuitem", wait=1.2)
    act("设备与连接", "tab", wait=1.2)
    snap("devices")
    print("round3 targeted proofs done", flush=True)


if __name__ == "__main__":
    main()