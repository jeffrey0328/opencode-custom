"""Second-round independent inspection of the NEW packaged rehearsal window.

Same-size (1286x852) screenshots against the fourth draft, plus interaction
proofs for the workspace tabs, overlay, providers and picker. Never touches the
user's trial window or daily app.
"""
import ctypes
import json
import time
from pathlib import Path

import win32gui as g

from preview import ROOT, check_service, checked_build, process, request
from ui_click import click, locate, main_window, dismiss_notices, _click_node
from window_ui import read_window
import shot

ctypes.windll.user32.SetProcessDpiAwarenessContext(-4)
OUT = ROOT / "round2"
OUT.mkdir(exist_ok=True)
shot.RECORD = ROOT / "rehearsal.json"


def main():
    build = checked_build()
    state = json.loads((ROOT / "rehearsal.json").read_text(encoding="utf-8"))
    registration, _ = check_service(state, build)
    pid = state["desktop"]["pid"]
    if process(pid) != state["desktop"]:
        raise RuntimeError("演练进程已变化")
    hwnd = main_window(pid)
    dismiss_notices(hwnd, pid)

    def dump(tag):
        names = [(n["role"], n["name"][:30]) for n in read_window(hwnd) if n["name"] and not n["offscreen"]]
        print(tag, names[5:45], flush=True)

    def snap(name):
        shot.capture(OUT / f"r2-{name}.png")

    def act(label, role="button", wait=1.0):
        try:
            click(hwnd, pid, label, role)
            time.sleep(wait)
            return True
        except Exception as exc:
            print("skip", label, str(exc)[:80], flush=True)
            return False

    def coord(x, y, wait=1.0):
        ox, oy = g.ClientToScreen(hwnd, (0, 0))
        _click_node(hwnd, pid, {"rect": (ox + x - 11, oy + y - 11, 22, 22)})
        time.sleep(wait)

    act("首页", wait=1.5)
    dump("home")
    if not any(n["name"] == "提示词" for n in read_window(hwnd)):
        # First-run privacy landing: pick the sample project once, then home is the draft.
        act("project", wait=1.2)
        act("首页", wait=1.2)
        dump("home-after-select")
    snap("home")
    act("拓展", wait=.8)
    dump("ext-home")
    snap("ext-home")
    g.PostMessage(hwnd, 0x0100, 0x1B, 0)  # Esc
    time.sleep(.6)
    ids = json.loads((ROOT / "demo.json").read_text(encoding="utf-8")) if (ROOT / "demo.json").exists() else None
    if ids:
        from preview import open_session
        open_session(state, ids)
        time.sleep(1.5)
    dump("chat")
    snap("chat")
    act("拓展", wait=.8)
    dump("ext-chat")
    snap("ext-chat")
    g.PostMessage(hwnd, 0x0100, 0x1B, 0)
    time.sleep(.6)
    coord(1117, 32, 1.2)
    dump("workspace")
    snap("workspace")
    act("网页", wait=1.2)
    dump("web-tab")
    snap("web-tab")
    act("添加页面", wait=.8)
    dump("second-tab")
    act("文件", wait=1.0)
    dump("files-tab")
    snap("files")
    act("在独立标签页打开", wait=1.2)
    dump("overlay")
    snap("overlay")
    act("在右侧并排显示", wait=1.2)
    dump("dock")
    snap("dock")
    act("返回对话", wait=1.0)
    dump("back")
    act("更多")
    act("设置", "menuitem", wait=1.2)
    act("提供商与模型", "tab", wait=1.0)
    snap("providers")
    act("添加提供商", wait=1.0)
    dump("add")
    snap("add")
    act("自定义", wait=1.0)
    dump("custom")
    snap("custom")
    act("取消", wait=.8)
    coord(1069, 101, .8)
    dump("closed")
    try:
        model = [n for n in read_window(hwnd) if n["role"] == "button" and ("免费" in n["name"] or "模型" in n["name"])]
        if model:
            click(hwnd, pid, model[0]["name"])
            time.sleep(1.0)
    except Exception as exc:
        print("skip picker", str(exc)[:70], flush=True)
    dump("picker")
    snap("picker")
    act("添加提供商", wait=1.0)
    dump("picker-add")
    act("取消", wait=.8)
    dump("picker-return")
    snap("picker-return")
    coord(1069, 101, .6)
    act("更多")
    act("设置", "menuitem", wait=1.0)
    act("设备与连接", "tab", wait=1.2)
    snap("devices")
    coord(1069, 101, .6)
    act("首页", wait=1.2)
    dump("end")
    print("round2 inspection done", flush=True)


if __name__ == "__main__":
    main()