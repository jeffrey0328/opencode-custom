"""Read one window's accessible text and bounds with Windows UI Automation.

Read-only: it never captures the screen, moves focus, clicks, or starts a process.
It reads only the HWND it is given, or the visible windows of one pid.
"""
import argparse
import ctypes
import json
import sys
from ctypes import wintypes

MAIN_WINDOW_CLASS = "Chrome_WidgetWin_1"
GW_OWNER = 4
GWL_EXSTYLE = -20
WS_EX_TOOLWINDOW = 0x00000080

# Bounds must use desktop pixels, like UI Automation reports them, even when the process is not DPI aware.
try:
    ctypes.windll.user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
except (AttributeError, OSError):
    pass

_user32 = ctypes.WinDLL("user32", use_last_error=True)
_get_window_long = getattr(_user32, "GetWindowLongPtrW", _user32.GetWindowLongW)

_user32.IsWindow.argtypes = [wintypes.HWND]
_user32.IsWindow.restype = wintypes.BOOL
_user32.IsWindowVisible.argtypes = [wintypes.HWND]
_user32.IsWindowVisible.restype = wintypes.BOOL
_user32.IsHungAppWindow.argtypes = [wintypes.HWND]
_user32.IsHungAppWindow.restype = wintypes.BOOL
_user32.IsIconic.argtypes = [wintypes.HWND]
_user32.IsIconic.restype = wintypes.BOOL
_user32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
_user32.GetWindowThreadProcessId.restype = wintypes.DWORD
_user32.GetWindow.argtypes = [wintypes.HWND, wintypes.UINT]
_user32.GetWindow.restype = wintypes.HWND
_user32.GetClassNameW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
_user32.GetClassNameW.restype = ctypes.c_int
_user32.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
_user32.GetWindowTextW.restype = ctypes.c_int
_user32.GetWindowRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
_user32.GetWindowRect.restype = wintypes.BOOL
_get_window_long.argtypes = [wintypes.HWND, ctypes.c_int]
_get_window_long.restype = ctypes.c_ssize_t

CONTROL_TYPES = {
    50000: "button",
    50001: "calendar",
    50002: "checkbox",
    50003: "combobox",
    50004: "edit",
    50005: "hyperlink",
    50006: "image",
    50007: "listitem",
    50008: "list",
    50009: "menu",
    50010: "menubar",
    50011: "menuitem",
    50012: "progressbar",
    50013: "radio",
    50014: "scrollbar",
    50015: "slider",
    50016: "spinner",
    50017: "statusbar",
    50018: "tab",
    50019: "tabitem",
    50020: "text",
    50021: "toolbar",
    50022: "tooltip",
    50023: "tree",
    50024: "treeitem",
    50025: "custom",
    50026: "group",
    50027: "thumb",
    50028: "datagrid",
    50029: "dataitem",
    50030: "document",
    50031: "splitbutton",
    50032: "window",
    50033: "pane",
    50034: "header",
    50035: "headeritem",
    50036: "table",
    50037: "titlebar",
    50038: "separator",
    50039: "semanticzoom",
    50040: "appbar",
}

# Reading a pattern is one more cross-process call, so patterns are read only for the roles that carry them.
SELECTABLE_ROLES = {
    "option",
    "listitem",
    "radio",
    "checkbox",
    "tab",
    "treeitem",
    "menuitemradio",
    "menuitemcheckbox",
    "dataitem",
    "gridcell",
    "row",
}
VALUE_ROLES = {"textbox", "edit", "combobox", "document"}

_UIA = None


def _automation():
    """Create UI Automation once; generating its comtypes wrapper touches no window."""
    global _UIA
    if _UIA is None:
        import comtypes.client
        comtypes.client.GetModule("UIAutomationCore.dll")
        from comtypes.gen import UIAutomationClient
        api = comtypes.client.CreateObject(
            UIAutomationClient.CUIAutomation, interface=UIAutomationClient.IUIAutomation)
        _UIA = api, UIAutomationClient
    return _UIA


def _cache_request(api, uia):
    request = api.CreateCacheRequest()
    request.TreeScope = uia.TreeScope_Element
    for identifier in (
        uia.UIA_NamePropertyId,
        uia.UIA_ControlTypePropertyId,
        uia.UIA_ClassNamePropertyId,
        uia.UIA_AutomationIdPropertyId,
        uia.UIA_ProcessIdPropertyId,
        uia.UIA_BoundingRectanglePropertyId,
        uia.UIA_IsEnabledPropertyId,
        uia.UIA_IsOffscreenPropertyId,
        uia.UIA_IsKeyboardFocusablePropertyId,
        uia.UIA_AriaRolePropertyId,
        uia.UIA_AriaPropertiesPropertyId,
        uia.UIA_ValueValuePropertyId,
        uia.UIA_SelectionItemIsSelectedPropertyId,
    ):
        request.AddProperty(identifier)
    request.AddPattern(uia.UIA_ValuePatternId)
    request.AddPattern(uia.UIA_SelectionItemPatternId)
    request.AddPattern(uia.UIA_TogglePatternId)
    return request


def _text(value):
    return " ".join(value.split()) if isinstance(value, str) else ""


def _aria(value):
    result = {}
    if not isinstance(value, str):
        return result
    for part in value.split(";"):
        key, separator, item = part.partition("=")
        if separator:
            result[key.strip().lower()] = item.strip()
    return result


def _rect(value):
    if value is None:
        return None
    try:
        numbers = tuple(float(item) for item in value)
    except (TypeError, ValueError):
        return None
    if len(numbers) != 4:
        return None
    return tuple(int(round(item)) for item in numbers)


def _boolean(value):
    return None if value is None else bool(value)


def _pattern(element, uia, pattern_id, interface):
    try:
        return element.GetCachedPattern(pattern_id).QueryInterface(interface)
    except Exception:
        return None


def _value(element, uia, cached):
    pattern = _pattern(element, uia, uia.UIA_ValuePatternId, uia.IUIAutomationValuePattern)
    if pattern is not None:
        try:
            text = pattern.CachedValue
            if isinstance(text, str):
                return text
        except Exception:
            pass
    text = cached(uia.UIA_ValueValuePropertyId)
    return text if isinstance(text, str) else None


def _selected(element, uia, aria):
    for key in ("checked", "selected"):
        if key in aria:
            return aria[key].lower() == "true"
    pattern = _pattern(element, uia, uia.UIA_SelectionItemPatternId, uia.IUIAutomationSelectionItemPattern)
    if pattern is not None:
        try:
            return bool(pattern.CachedIsSelected)
        except Exception:
            pass
    # The MSAA bridge can expose a radio button through Toggle instead of SelectionItem.
    toggle = _pattern(element, uia, uia.UIA_TogglePatternId, uia.IUIAutomationTogglePattern)
    if toggle is None:
        return None
    try:
        return toggle.CachedToggleState == uia.ToggleState_On
    except Exception:
        return None


def _node(element, uia, depth):
    def cached(identifier):
        try:
            return element.GetCachedPropertyValueEx(identifier, 1)
        except Exception:
            return None

    aria = _aria(cached(uia.UIA_AriaPropertiesPropertyId))
    control = cached(uia.UIA_ControlTypePropertyId)
    control_name = CONTROL_TYPES.get(control, f"type{control}")
    role = _text(cached(uia.UIA_AriaRolePropertyId)) or control_name
    selected = _selected(element, uia, aria) if (
        role in SELECTABLE_ROLES or "checked" in aria or "selected" in aria) else None
    return {
        "depth": depth,
        "name": _text(cached(uia.UIA_NamePropertyId)),
        "role": role,
        "control": control_name,
        "class_name": _text(cached(uia.UIA_ClassNamePropertyId)),
        "automation_id": _text(cached(uia.UIA_AutomationIdPropertyId)),
        "pid": cached(uia.UIA_ProcessIdPropertyId),
        "rect": _rect(cached(uia.UIA_BoundingRectanglePropertyId)),
        "enabled": _boolean(cached(uia.UIA_IsEnabledPropertyId)),
        "offscreen": _boolean(cached(uia.UIA_IsOffscreenPropertyId)),
        "focusable": _boolean(cached(uia.UIA_IsKeyboardFocusablePropertyId)),
        "value": _value(element, uia, cached) if role in VALUE_ROLES else None,
        "selected": selected,
        "aria": aria,
    }


def read_window(hwnd, limit=4000):
    """Return the control tree of one HWND as plain dictionaries, in tree order."""
    api, uia = _automation()
    request = _cache_request(api, uia)
    root = api.ElementFromHandleBuildCache(int(hwnd), request)
    condition = api.CreateTrueCondition()
    found = []
    pending = [(root, 0)]
    while pending and len(found) < limit:
        element, depth = pending.pop()
        found.append(_node(element, uia, depth))
        try:
            children = element.FindAllBuildCache(uia.TreeScope_Children, condition, request)
            count = children.Length
        except Exception:
            continue
        for index in range(count - 1, -1, -1):
            pending.append((children.GetElement(index), depth + 1))
    return found


def window_info(hwnd):
    hwnd = int(hwnd)
    if not _user32.IsWindow(hwnd):
        raise RuntimeError(f"窗口句柄无效：{hwnd:#x}")
    pid = wintypes.DWORD()
    _user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    bounds = wintypes.RECT()
    if not _user32.GetWindowRect(hwnd, ctypes.byref(bounds)):
        raise OSError(ctypes.get_last_error(), "无法读取窗口位置")
    class_name = ctypes.create_unicode_buffer(512)
    _user32.GetClassNameW(hwnd, class_name, len(class_name))
    title = ctypes.create_unicode_buffer(512)
    _user32.GetWindowTextW(hwnd, title, len(title))
    return {
        "hwnd": hwnd,
        "pid": int(pid.value),
        "class": class_name.value,
        "title": title.value,
        "rect": (bounds.left, bounds.top, bounds.right - bounds.left, bounds.bottom - bounds.top),
        "visible": bool(_user32.IsWindowVisible(hwnd)),
        "owner": int(_user32.GetWindow(hwnd, GW_OWNER) or 0),
        "tool_window": bool((_get_window_long(hwnd, GWL_EXSTYLE) & 0xFFFFFFFF) & WS_EX_TOOLWINDOW),
        "minimized": bool(_user32.IsIconic(hwnd)),
        "hung": bool(_user32.IsHungAppWindow(hwnd)),
    }


def visible_windows(pid):
    found = []
    callback_type = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

    @callback_type
    def collect(hwnd, _):
        owner = wintypes.DWORD()
        _user32.GetWindowThreadProcessId(hwnd, ctypes.byref(owner))
        if owner.value == pid and _user32.IsWindowVisible(hwnd):
            found.append(int(hwnd))
        return True

    _user32.EnumWindows(collect, 0)
    return found


def main_window(pid, title=None, windows=None, limit=4000):
    """Verify and return the pid's main Electron window and its control tree.

    A candidate must be visible, top-level, the expected Chromium window class,
    owned by pid, responsive, and (when title is given) contain that title.
    """
    notes = []
    candidates = []
    for hwnd in windows if windows is not None else visible_windows(pid):
        try:
            info = window_info(hwnd)
        except (RuntimeError, OSError) as error:
            notes.append(f"{int(hwnd):#x}：{error}")
            continue
        if info["pid"] != pid or not info["visible"] or info["owner"] or info["tool_window"]:
            continue
        if info["class"] != MAIN_WINDOW_CLASS:
            notes.append(f"{hwnd:#x}：窗口类为 {info['class']!r}")
            continue
        if info["hung"]:
            notes.append(f"{hwnd:#x}：窗口无响应")
            continue
        if info["minimized"]:
            notes.append(f"{hwnd:#x}：窗口已最小化")
            continue
        width, height = info["rect"][2], info["rect"][3]
        if width <= 0 or height <= 0:
            notes.append(f"{hwnd:#x}：窗口尺寸无效")
            continue
        try:
            nodes = read_window(hwnd, limit)
        except Exception as error:
            notes.append(f"{hwnd:#x}：无法读取控件树（{error}）")
            continue
        if len(nodes) < 2:
            notes.append(f"{hwnd:#x}：控件树为空，无障碍树可能未开启")
            continue
        if info["pid"] != nodes[0].get("pid"):
            notes.append(f"{hwnd:#x}：窗口与控件树不属于同一进程")
            continue
        if title and not any(title in node["name"] for node in nodes):
            notes.append(f"{hwnd:#x}：控件树中没有标题「{title}」")
            continue
        candidates.append((width * height, hwnd, nodes))
    if not candidates:
        detail = "；".join(notes[:4]) or "该进程没有可见的主窗口"
        raise RuntimeError(
            f"未核实到试用主窗口（{detail}）。本工具只读，不会启动或操作窗口；"
            "控件树为空时 Electron 可能未开启无障碍树，可用 --force-renderer-accessibility 重新打开试用程序。")
    candidates.sort(key=lambda item: item[0], reverse=True)
    _, hwnd, nodes = candidates[0]
    return hwnd, nodes


def _print_window(hwnd, nodes, show_all):
    info = window_info(hwnd)
    left, top, width, height = info["rect"]
    print(f"HWND {hwnd:#010x}  pid={info['pid']}  class={info['class']}  "
          f"rect={left},{top} {width}x{height}  title={info['title']}")
    for node in nodes:
        if not show_all and not node["name"]:
            continue
        x, y, w, h = node["rect"] or (0, 0, 0, 0)
        flags = []
        if node["enabled"] is False:
            flags.append("disabled")
        if node["offscreen"]:
            flags.append("offscreen")
        if node["selected"] is True:
            flags.append("selected")
        if node["value"]:
            flags.append("value=" + json.dumps(node["value"], ensure_ascii=False))
        suffix = " " + " ".join(flags) if flags else ""
        print(f"{'  ' * node['depth']}{x:5},{y:5} {w:4}x{h:<4} [{node['role']}] {node['name']}{suffix}")


def main():
    parser = argparse.ArgumentParser(description="读取一个窗口的控件文本和位置（只读 UI Automation）")
    parser.add_argument("--hwnd", type=lambda value: int(value, 0), help="窗口句柄，例如 0x1A2B 或 6699")
    parser.add_argument("--pid", type=int, help="进程编号；没有 --hwnd 时使用")
    parser.add_argument("--title", help="在进程窗口里查找的标题，例如当前会话标题")
    parser.add_argument("--json", action="store_true", help="输出 JSON")
    parser.add_argument("--all", action="store_true", help="文本输出也包含没有名字的容器")
    parser.add_argument("--limit", type=int, default=4000, help="最多读取的控件数")
    args = parser.parse_args()
    if args.hwnd is not None:
        hwnd = args.hwnd
        nodes = read_window(hwnd, args.limit)
    elif args.pid is not None:
        hwnd, nodes = main_window(args.pid, args.title, limit=args.limit)
    else:
        parser.error("需要 --hwnd 或 --pid")
    if args.json:
        print(json.dumps({"hwnd": hwnd, "window": window_info(hwnd), "nodes": nodes}, ensure_ascii=False, indent=2))
    else:
        _print_window(hwnd, nodes, args.all)


if __name__ == "__main__":
    if sys.platform != "win32":
        raise SystemExit("仅支持 Windows")
    main()
