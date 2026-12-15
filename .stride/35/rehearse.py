"""Exercise only the disposable packaged rehearsal window, not the user's trial."""
import argparse
import json
import subprocess
import sys
import time
from pathlib import Path

import win32con
import win32gui

from preview import (EXE, ROOT, check_service, checked_build, launch, open_session, process,
                     same_path, verify_requests, wait_window)
from verify import DEMO, RECORD, trial
from recording_check import check as check_recording
from ui_click import click, locate, main_window
from window_ui import read_window, window_info


def window(state):
    desktop = state["desktop"]
    if not same_path(desktop["path"], EXE) or process(desktop["pid"]) != desktop:
        raise RuntimeError("演练窗口归属变化")
    return main_window(desktop["pid"])


def reopen(state, registration, home):
    ids = json.loads(DEMO.read_text(encoding="utf-8"))
    verify_requests(registration, home, ids)
    hwnd = window(state)
    win32gui.PostMessage(hwnd, win32con.WM_CLOSE, 0, 0)
    deadline = time.monotonic() + 30
    while win32gui.IsWindowVisible(hwnd) and time.monotonic() < deadline:
        time.sleep(.2)
    if win32gui.IsWindowVisible(hwnd):
        raise RuntimeError("关闭后窗口仍可见")
    build = checked_build()
    check_service(state, build)
    recording = subprocess.Popen([sys.executable, str(ROOT.parent / "record-startup.py"), str(ROOT),
                                  str(ROOT / "again.mp4"), "--packaged"], stdin=subprocess.PIPE, text=True)
    current = process(state["desktop"]["pid"])
    if current is None:
        child = launch(home)
        current = process(child.pid)
        if not current or not same_path(current["path"], EXE):
            raise RuntimeError("无法核实新进程")
        state["desktop"] = current
        RECORD.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")
    elif current == state["desktop"]:
        launch(home, "--opencode-task=new-window")
    else:
        raise RuntimeError("演练进程已更换")
    recording.stdin.write(f"{current['pid']}\n")
    recording.stdin.close()
    wait_window(current)
    check_service(state, build)
    open_session(state, ids)
    if recording.wait(timeout=90):
        raise RuntimeError("再次启动录制失败")
    again = check_recording(ROOT / "again.mp4", state)
    print(f"重开录像完整：{again['frames']} 帧 / {again['seconds']} 秒")
    verify_requests(registration, home, ids)
    if not any(n["name"] == "周报整理 · 演练" for n in read_window(window(state))):
        raise RuntimeError("未恢复演练对话")
    print("关闭并重新打开后，原后台、同一对话的两张卡仍在。")


class Screen:
    def __init__(self, state):
        self.hwnd = window(state)
        self.pid = state["desktop"]["pid"]

    def locate(self, label, role=None):
        return locate(self.hwnd, label, role)

    def click(self, label, role="button"):
        click(self.hwnd, self.pid, label, role)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["inspect", "click", "reopen"])
    parser.add_argument("labels", nargs="*")
    args = parser.parse_args()
    state, registration, home = trial()
    if args.action == "reopen":
        reopen(state, registration, home)
    else:
        screen = Screen(state)
        if args.action == "click":
            for item in args.labels:
                screen.click(*item.split("|"))
        print(window_info(screen.hwnd))
        for node in read_window(screen.hwnd):
            if node["name"] and not node["offscreen"]:
                print(node["role"], node["name"][:85], node["rect"], node["enabled"], node["selected"])
