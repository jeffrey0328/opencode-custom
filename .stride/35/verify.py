"""Exercise the packaged application through its real window, with disposable requests.

Setup (session and cards) is created with the local API; the two cards are then
answered by posting real mouse clicks to the packaged window and reading the
resulting control state with UI Automation. The API is used only to prove what
happened afterwards, never as the acceptance path.
"""
import argparse
import json
import subprocess
import sys
import time
from pathlib import Path

from preview import (ROOT, check_service, checked_build, create_requests, digest, launch, open_session,
                     process, request, start_isolated, wait_window, write_new)
from recording_check import check as check_recording
from ui_click import click, dismiss_notices, locate, main_window
from window_ui import visible_windows, window_info

RECORD = ROOT / "rehearsal.json"
DEMO = ROOT / "demo.json"
STARTUP = ROOT / "startup.mp4"
LEGACY_STARTUP = ROOT / "first.mp4"

QUESTION_OPTION = ("进展", "option")


def recording_path():
    if STARTUP.exists():
        return STARTUP
    if LEGACY_STARTUP.exists():
        return LEGACY_STARTUP
    return STARTUP


def trial():
    build = checked_build()
    if digest(Path(build["installer"])) != build["installerSha256"]:
        raise RuntimeError("安装包摘要与本次打包结果不一致")
    if not RECORD.exists():
        recording = subprocess.Popen([sys.executable, str(ROOT.parent / "record-startup.py"), str(ROOT),
                                      str(STARTUP), "--packaged"], stdin=subprocess.PIPE, text=True)
        state, registration = start_isolated(build, RECORD, "bean35-check-", recording)
        if recording.wait(timeout=90):
            raise RuntimeError("首次启动录制失败")
    else:
        state = json.loads(RECORD.read_text(encoding="utf-8"))
        registration, _ = check_service(state, build)
    home = Path(state["home"])
    if not home.name.startswith("bean35-check-") or home.parent != Path(home.anchor):
        raise RuntimeError("只可在专属演练目录执行")
    wait_window(state["desktop"])
    return state, registration, home


def ensure_window(state):
    """Return the rehearsal window, opening one only when the desktop has none."""
    desktop = state["desktop"]
    if process(desktop["pid"]) is None:
        raise RuntimeError("演练桌面进程已结束；不能在不重建演练目录的前提下复用。"
                           "如需重建，请人工确认后删除 preview/rehearsal.json 重新执行（会生成新演练目录）。")
    try:
        return main_window(desktop["pid"])
    except RuntimeError:
        if visible_windows(desktop["pid"]):
            raise
        launch(Path(state["home"]), "--opencode-task=new-window")
        wait_window(desktop)
        return main_window(desktop["pid"])


def wait_title(hwnd, title, timeout=25):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if window_info(hwnd)["title"].startswith(title):
            return
        time.sleep(.2)
    raise RuntimeError(f"窗口标题未切到本次演练会话：{window_info(hwnd)['title']}")


def pending(registration, home, session):
    route = "/api/session/" + session
    return {"form": request(registration, home / "project", f"{route}/form")["data"],
            "permission": request(registration, home / "project", f"{route}/permission")["data"]}


def wait_reply(registration, home, ids, handled, keep_other):
    """Wait until the handled card is gone; on the first card the other stays pending."""
    other = "permission" if handled == "form" else "form"
    deadline = time.monotonic() + 20
    while time.monotonic() < deadline:
        left = pending(registration, home, ids["session"])
        wanted = [ids[other]] if keep_other else []
        if [item["id"] for item in left[handled]] == [] and \
                [item["id"] for item in left[other]] == wanted:
            return
        time.sleep(.25)
    left = pending(registration, home, ids["session"])
    raise RuntimeError(f"点击处理 {handled} 后状态不符：form={[i['id'] for i in left['form']]} "
                       f"permission={[i['id'] for i in left['permission']]}")


def wait_gone(hwnd, label, role, timeout=8):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            locate(hwnd, label, role, timeout=.1)
        except RuntimeError:
            return
        time.sleep(.2)
    raise RuntimeError(f"{label} 处理后仍留在窗口中")


def choose(hwnd, pid, label, role):
    click(hwnd, pid, label, role, expect=True)


def confirm(hwnd, pid, label):
    locate(hwnd, label, "button")
    # A product notice can float over the lower-right buttons; close it first.
    dismiss_notices(hwnd, pid)
    click(hwnd, pid, label, "button")


def exercise(state, registration, home, first, decision):
    title = f"演练 · {first} · {decision} · {time.strftime('%H%M%S')}"
    ids = create_requests(registration, home, title)
    hwnd = ensure_window(state)
    pid = state["desktop"]["pid"]
    # Switch sessions by clicking the sidebar row, never by launching the app again.
    try:
        locate(hwnd, title, "button", timeout=12)
    except RuntimeError:
        try:
            locate(hwnd, "新对话", "button", timeout=.5)
        except RuntimeError:
            click(hwnd, pid, "切换侧边栏", "button")
        locate(hwnd, title, "button", timeout=12)
    click(hwnd, pid, title, "button")
    wait_title(hwnd, title)

    # Both cards must be on screen before either is handled.
    locate(hwnd, QUESTION_OPTION[0], QUESTION_OPTION[1])
    locate(hwnd, "允许一次", "radio")
    locate(hwnd, "拒绝", "radio")

    for index, kind in enumerate((first, "permission" if first == "form" else "form")):
        keep_other = index == 0
        if kind == "form":
            choose(hwnd, pid, *QUESTION_OPTION)
            confirm(hwnd, pid, "提交")
            wait_reply(registration, home, ids, "form", keep_other)
            wait_gone(hwnd, QUESTION_OPTION[0], QUESTION_OPTION[1])
            if keep_other:
                locate(hwnd, "允许一次", "radio")  # the other card survives
        else:
            option = "允许一次" if decision == "once" else "拒绝"
            choose(hwnd, pid, option, "radio")
            confirm(hwnd, pid, "确认")
            wait_reply(registration, home, ids, "permission", keep_other)
            wait_gone(hwnd, option, "radio")
            if keep_other:
                locate(hwnd, QUESTION_OPTION[0], QUESTION_OPTION[1])

    left = pending(registration, home, ids["session"])
    if left["form"] or left["permission"]:
        raise RuntimeError("两张卡处理后仍有待处理请求")
    print(f"先点 {first}（{decision}），再点另一张卡，均由窗口点击完成。")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--demo", action="store_true")
    args = parser.parse_args()
    state, registration, home = trial()
    recording = check_recording(recording_path(), state)
    print(f"启动录像完整：{recording['file']} {recording['frames']} 帧 / {recording['seconds']} 秒 "
          f"{recording['size'][0]}×{recording['size'][1]}")
    if args.demo:
        if not DEMO.exists():
            write_new(DEMO, create_requests(registration, home, "周报整理 · 演练"))
        open_session(state, json.loads(DEMO.read_text(encoding="utf-8")))
    else:
        for first, decision in [("form", "once"), ("permission", "once"), ("permission", "reject")]:
            exercise(state, registration, home, first, decision)
    # Leave the rehearsal window below the user's trial window so later read-only
    # checks of the trial are not polluted by occlusion freezing.
    import win32con
    import win32gui
    win32gui.SetWindowPos(main_window(state["desktop"]["pid"]), win32con.HWND_NOTOPMOST, 0, 0, 0, 0,
                          win32con.SWP_NOACTIVATE | win32con.SWP_NOMOVE | win32con.SWP_NOSIZE)
