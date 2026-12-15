"""Checks for the trial session's two pending requests."""


def check_pending(session, form_id, permission_id, report, forms, permissions):
    if not isinstance(forms, list) or not isinstance(permissions, list):
        raise ValueError("请求列表格式错误")
    if len(forms) != 1 or len(permissions) != 1:
        raise ValueError("待处理请求数量不符或已有请求被处理")
    form, permission = forms[0], permissions[0]
    field = {
        "key": "q0",
        "type": "multiselect",
        "title": "周报重点",
        "description": "这份周报想突出哪些内容？",
        "options": [{"value": "进展", "label": "进展"}, {"value": "风险", "label": "风险"}],
        "custom": True,
    }
    if (form.get("id") != form_id or form.get("sessionID") != session
            or form.get("metadata", {}).get("kind") != "question"
            or len(form.get("fields", [])) != 1
            or any(form["fields"][0].get(key) != value for key, value in field.items())):
        raise ValueError("问题请求不是指定会话的预期请求")
    if (permission.get("id") != permission_id or permission.get("sessionID") != session
            or permission.get("action") != "read" or permission.get("resources") != [report]
            or permission.get("metadata", {}).get("input", {}).get("filePath") != report):
        raise ValueError("权限请求的会话或读取范围不符")
