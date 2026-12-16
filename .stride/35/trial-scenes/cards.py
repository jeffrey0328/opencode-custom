"""Reopen the trial's existing question and permission cards on explicit request."""
import json
import re
from pathlib import Path

import launch


def checked_state():
    state = json.loads(launch.state_file.read_text(encoding="utf-8"))
    home = Path(state["home"])
    if (not home.is_absolute() or home.parent != Path(home.anchor)
            or not home.name.startswith("bean35-dual-")):
        raise RuntimeError("试用目录不符合独立目录约定；保留现场")
    for item in (home, home / "project", home / "state", home / "state" / "opencode"):
        launch.preview.plain(item)
    return state


def main():
    if not launch.state_file.exists():
        # The normal first launch creates the isolated home, project and seed sessions.
        launch.main()
    else:
        checked_state()
        launch.main()

    state = checked_state()
    build = launch.preview.checked_build()
    registration, _ = launch.preview.check_service(state, build)
    saved = json.loads(launch.seed_file.read_text(encoding="utf-8"))
    sid = saved["cards"]["session"]
    if not isinstance(sid, str) or not re.fullmatch(r"ses[A-Za-z0-9._-]+", sid) or ".." in sid:
        raise RuntimeError("卡片会话编号无效；保留现场")
    project = Path(state["home"]) / "project"
    report = str(project / "示例周报.txt")
    base = f"/api/session/{sid}"
    info = launch.preview.request(registration, project, base)["data"]
    if info["id"] != sid or not launch.preview.same_path(info["location"]["directory"], project):
        raise RuntimeError("卡片会话与独立项目不符；保留现场")

    forms = launch.preview.request(registration, project, base + "/form")["data"]
    permissions = launch.preview.request(registration, project, base + "/permission")["data"]
    if not isinstance(forms, list) or not isinstance(permissions, list):
        raise RuntimeError("待处理列表格式错误；保留现场")
    field = {
        "key": "q0", "type": "multiselect", "title": "周报重点",
        "description": "这份周报想突出哪些内容？",
        "options": [{"value": "进展", "label": "进展"}, {"value": "风险", "label": "风险"}],
        "custom": True,
    }
    matching_form = any(
        form.get("sessionID") == sid and form.get("metadata", {}).get("kind") == "question"
        and len(form.get("fields", [])) == 1
        and all(form["fields"][0].get(key) == value for key, value in field.items())
        for form in forms
    )
    matching_permission = any(
        permission.get("sessionID") == sid and permission.get("action") == "read"
        and permission.get("resources") == [report]
        and permission.get("metadata", {}).get("input", {}).get("filePath") == report
        for permission in permissions
    )
    if not matching_form:
        launch.preview.request(registration, project, base + "/form", {
            "title": "问题", "metadata": {"kind": "question"}, "fields": [field],
        })
    if not matching_permission:
        permission = launch.preview.request(registration, project, base + "/permission", {
            "action": "read", "resources": [report], "metadata": {"input": {"filePath": report}},
        })["data"]
        if permission.get("effect") != "ask":
            raise RuntimeError("读取权限未进入待确认状态；保留现场")
    launch.preview.open_session(state, {"session": sid})
    print("已打开问题与权限体验会话。")


if __name__ == "__main__":
    main()
