"""Operate the packaged rehearsal window through its real native controls.

The window is read with UI Automation (window_ui, read-only), then a click is
delivered as Windows mouse messages to the window's client area, so it travels
through Chromium's normal input path. Every action asserts the control changed
state; a click that did not register raises instead of being reported as a pass.
"""
import time

import win32con
import win32gui
import win32process

from window_ui import read_window, visible_windows, window_info

MAIN_CLASS = "Chrome_WidgetWin_1"


def main_window(pid):
    """Return the one visible main window of pid, refusing anything ambiguous."""
    windows = [window_info(hwnd) for hwnd in visible_windows(pid)]
    main = [w["hwnd"] for w in windows
            if w["class"] == MAIN_CLASS and not w["owner"] and not w["tool_window"]
            and not w["hung"] and not w["minimized"]]
    if len(main) != 1:
        raise RuntimeError(f"需要唯一可见的演练窗口，当前 {len(main)} 个")
    # Chromium freezes occluded pages: timers and UIA stop. Raise without focus so
    # an older isolated window at the same position cannot pollute the reading.
    win32gui.SetWindowPos(main[0], win32con.HWND_TOPMOST, 0, 0, 0, 0,
                          win32con.SWP_NOACTIVATE | win32con.SWP_NOMOVE | win32con.SWP_NOSIZE)
    return main[0]


def _controls(hwnd, label, role):
    return [node for node in read_window(hwnd)
            if node["name"] == label and (not role or node["role"] == role)
            and node["enabled"] and not node["offscreen"]
            and node["rect"] and min(node["rect"][2:]) > 0]


def locate(hwnd, label, role=None, timeout=12, count=1):
    """Wait until exactly `count` enabled on-screen controls carry the label."""
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        hits = _controls(hwnd, label, role)
        if len(hits) == count:
            return hits[0] if count == 1 else hits
        time.sleep(.1)
    seen = [node["role"] for node in _controls(hwnd, label, role)]
    raise RuntimeError(f"{label} / {role}：需要 {count} 项，实际看到 {len(seen)} 项 {seen}")


def state(hwnd, label, role=None):
    """Read a control's settled selection state (True/False/None)."""
    node = locate(hwnd, label, role)
    return node["selected"]


def wait_state(hwnd, label, role, expected, timeout=4):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            if state(hwnd, label, role) == expected:
                return True
        except RuntimeError:
            pass
        time.sleep(.1)
    return False


def _click_node(hwnd, pid, node):
    if win32process.GetWindowThreadProcessId(hwnd)[1] != pid:
        raise RuntimeError("演练窗口已更换进程")
    if win32gui.IsIconic(hwnd):
        raise RuntimeError("演练窗口已最小化")
    x, y, width, height = node["rect"]
    origin = win32gui.ClientToScreen(hwnd, (0, 0))
    client = win32gui.GetClientRect(hwnd)
    # A control can be partly clipped by the scrollport; click its visible part.
    left = max(x, origin[0])
    top = max(y, origin[1])
    right = min(x + width, origin[0] + client[2])
    bottom = min(y + height, origin[1] + client[3])
    if right - left < 6 or bottom - top < 6:
        raise RuntimeError(f"控件可见区域过小：{node['name']} 屏幕 {node['rect']} 窗口 {client}")
    client_left, client_top = win32gui.ScreenToClient(hwnd, ((left + right) // 2, (top + bottom) // 2))
    if not win32gui.PtInRect(client, (client_left, client_top)):
        raise RuntimeError(f"控件不在演练窗口内：{node['name']} 屏幕 {node['rect']} "
                           f"客户区 {client_left},{client_top} 窗口 {client}")
    point = (client_left & 0xFFFF) | ((client_top & 0xFFFF) << 16)
    # Post (not Send): the app owns the click, the checker keeps moving.
    win32gui.PostMessage(hwnd, win32con.WM_MOUSEMOVE, 0, point)
    time.sleep(.03)
    win32gui.PostMessage(hwnd, win32con.WM_LBUTTONDOWN, win32con.MK_LBUTTON, point)
    time.sleep(.04)
    win32gui.PostMessage(hwnd, win32con.WM_LBUTTONUP, 0, point)


def dismiss_notices(hwnd, pid):
    """Close a floating product notice that covers the target (observed: 控制你的浏览器)."""
    for node in read_window(hwnd):
        if (node["role"] == "button" and node["name"] == "忽略" and node["enabled"]
                and not node["offscreen"] and node["rect"]):
            _click_node(hwnd, pid, node)
            time.sleep(.5)
            return True
    return False


def click(hwnd, pid, label, role="button", *, expect=None, attempts=3):
    """Click a control and, for selectable controls, require its state to change."""
    if win32gui.IsIconic(hwnd):
        win32gui.ShowWindow(hwnd, win32con.SW_RESTORE)
        time.sleep(.5)
    last = None
    for attempt in range(attempts):
        node = locate(hwnd, label, role)
        _click_node(hwnd, pid, node)
        if expect is None:
            return node
        if wait_state(hwnd, label, role, expect):
            return node
        last = state(hwnd, label, role)
        time.sleep(.2 * (attempt + 1))
    raise RuntimeError(f"点击 {label} / {role} 未生效：选中状态需要 {expect}，实际 {last}")
