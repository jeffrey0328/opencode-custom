"""Read-only check of the trial's visible window.

preview.verify() already proves the build, the dedicated backend, both pending
requests and that a window exists. This entry then reads the verified main HWND
with UI Automation only: the current session title, the question and permission
cards' copy, their controls, and that neither card was answered or confirmed.
It never starts, focuses, clicks or screenshots anything.
"""
import json
import sys
import time
from pathlib import Path

import preview
import window_ui

SESSION_TITLE = "黑豆试用 · 问题与权限"
REPORT_NAME = "示例周报.txt"

# Copy checked against the app dictionaries the trial ships:
#   packages/app/src/runtime/i18n/{zh,en}.ts and packages/ui/src/i18n/{zh,en}.ts
# Every pair is (simplified Chinese, default English); the question values are the seeded form data.
QUESTION_PROGRESS = ("问题 1 / 1", "1 of 1 questions")
QUESTION_TYPE = ("多选", "Multiple choice")
QUESTION_BODY = ("这份周报想突出哪些内容？", "这份周报想突出哪些内容？")
QUESTION_OPTIONS = (("进展", "进展"), ("风险", "风险"))
CUSTOM_ANSWER = ("或者，输入自己的答案…", "Type your own answer…")
SKIP = ("跳过", "Skip")
SUBMIT = ("提交", "Submit")

PERMISSION_TITLE = ("需要权限", "Permission required")
PERMISSION_DESCRIPTION = ("读取文件（匹配文件路径）", "Reading a file (matches the file path)")
# The finalized fourth-draft card shows the resource path and options, not a raw
# action value or an "操作" label row; expectations follow that copy.
PERMISSION_RESOURCES = ("资源", "Resources")
PERMISSION_ONCE = ("仅本次请求有效，不能保存授权。",
                   "Permission applies only to this request and cannot be saved.")
PERMISSION_OPTIONS = (("允许一次", "Allow once"), ("拒绝", "Deny"))
PERMISSION_CONFIRM_HINT = ("选择后，再点确认", "Choose an option, then confirm")
PERMISSION_CONFIRM = ("确认", "Confirm")

QUESTION_COPY = (
    ("问题进度", QUESTION_PROGRESS),
    ("问题类型", QUESTION_TYPE),
    ("问题正文", QUESTION_BODY),
    ("问题选项", QUESTION_OPTIONS[0]),
    ("问题选项", QUESTION_OPTIONS[1]),
    ("自填提示", CUSTOM_ANSWER),
    ("跳过按钮", SKIP),
    ("提交按钮", SUBMIT),
)

PERMISSION_COPY = (
    ("权限卡片标题", PERMISSION_TITLE),
    ("权限说明", PERMISSION_DESCRIPTION),
    ("权限资源标签", PERMISSION_RESOURCES),
    ("权限单次说明", PERMISSION_ONCE),
    ("权限选项", PERMISSION_OPTIONS[0]),
    ("权限选项", PERMISSION_OPTIONS[1]),
    ("权限确认提示", PERMISSION_CONFIRM_HINT),
    ("权限确认按钮", PERMISSION_CONFIRM),
)


def shown(node, bounds):
    if node["offscreen"]:
        return False
    rect = node["rect"]
    if not rect or rect[2] <= 0 or rect[3] <= 0:
        return False
    x, y, width, height = rect
    left, top, outer_width, outer_height = bounds
    return x < left + outer_width and left < x + width and y < top + outer_height and top < y + height


def require_copy(nodes, bounds, expected, label):
    if not any(expected in node["name"] and shown(node, bounds) for node in nodes):
        raise RuntimeError(f"窗口中未见{label}：{expected}")


def require_controls(nodes, bounds, expected, label, roles, enabled=True):
    hits = [
        node for node in nodes
        if node["role"] in roles and node["name"] == expected and shown(node, bounds)
        and (enabled is None or node["enabled"] is enabled)
    ]
    if not hits:
        state = "可操作" if enabled else "禁用"
        raise RuntimeError(f"窗口中未见{state}的{label}：{expected}")
    return hits


def require_unselected(nodes, bounds, expected, label, roles):
    hits = require_controls(nodes, bounds, expected, label, roles)
    states = [node["selected"] for node in hits]
    if any(state is True for state in states):
        raise RuntimeError(f"{label}「{expected}」已选中")
    if not any(state is False for state in states):
        raise RuntimeError(f"无法读取{label}「{expected}」的选中状态")


def detect_locale(nodes, bounds):
    chinese = ("问题 1 / 1", "多选", "需要权限")
    english = ("1 of 1 questions", "Multiple choice", "Permission required")
    zh = any(text in node["name"] and shown(node, bounds) for node in nodes for text in chinese)
    en = any(text in node["name"] and shown(node, bounds) for node in nodes for text in english)
    if zh and en:
        raise RuntimeError("窗口同时出现中文和英文卡片文案")
    if zh:
        return "zh"
    if en:
        return "en"
    raise RuntimeError("窗口中没有找到简体中文或默认英语的问题与权限文案")


def check_window(nodes, bounds, locale, report):
    column = 0 if locale == "zh" else 1
    require_copy(nodes, bounds, SESSION_TITLE, "当前会话标题")
    for label, text in QUESTION_COPY:
        require_copy(nodes, bounds, text[column], label)
    for label, text in PERMISSION_COPY:
        require_copy(nodes, bounds, text[column], label)
    require_copy(nodes, bounds, report, "权限资源路径")

    # Both question options and the custom answer field are usable, and none of them holds an answer yet.
    for option in QUESTION_OPTIONS:
        require_unselected(nodes, bounds, option[column], "问题选项", {"option", "listitem", "button"})
    field = require_controls(nodes, bounds, CUSTOM_ANSWER[column], "问题自填框", {"textbox", "edit"})
    if any(node["value"] and node["value"].strip() for node in field):
        raise RuntimeError("问题自填框已有内容")
    custom_readable = any(node["value"] is not None for node in field)
    require_controls(nodes, bounds, SKIP[column], "跳过按钮", {"button"})
    require_controls(nodes, bounds, SUBMIT[column], "提交按钮", {"button"})

    # The permission options can be chosen, but nothing is chosen and Confirm is still disabled.
    for option in PERMISSION_OPTIONS:
        require_unselected(nodes, bounds, option[column], "权限选项", {"radio"})
    require_controls(nodes, bounds, PERMISSION_CONFIRM[column], "权限确认按钮", {"button"}, enabled=False)
    return custom_readable


def verify():
    preview.verify()
    state = json.loads(preview.STATE.read_text(encoding="utf-8"))
    seed = json.loads(preview.SEED.read_text(encoding="utf-8"))
    if not all(seed.get(key) for key in ("session", "form", "permission")):
        raise RuntimeError("试用种子记录不完整")
    report = str(Path(state["home"]) / "project" / REPORT_NAME)
    pid = state["desktop"]["pid"]
    deadline = time.monotonic() + 20
    while True:
        try:
            hwnd, nodes = window_ui.main_window(pid, SESSION_TITLE, windows=preview.window_pids(pid))
            bounds = window_ui.window_info(hwnd)["rect"]
            locale = detect_locale(nodes, bounds)
            custom_readable = check_window(nodes, bounds, locale, report)
            break
        except RuntimeError:
            if time.monotonic() >= deadline:
                raise
            time.sleep(1)

    print(f"已只读核验试用主窗口 HWND {hwnd:#x}（界面语言：{'简体中文' if locale == 'zh' else '默认英语'}）。")
    print("当前会话标题、问题卡和权限卡文案与源码一致，选项、自填框和提交按钮均已展示且可操作。")
    print(f"问题未选中任何选项{'、自填框为空' if custom_readable else ''}；"
          "权限未选择且确认按钮保持禁用；两项请求继续待处理。")
    if not custom_readable:
        print("自填框的值为空未能通过无障碍属性读取，未作答状态以问题请求仍未处理为准。")


def main():
    if sys.platform != "win32":
        raise SystemExit("仅支持 Windows")
    try:
        verify()
    except (RuntimeError, ValueError, OSError) as error:
        raise SystemExit(f"未通过：{error}")


if __name__ == "__main__":
    main()
