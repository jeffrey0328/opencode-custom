import sys
from pathlib import Path
import seed

sys.stdout.reconfigure(encoding="utf-8")
folder = seed.HOME / "projects" / "黑豆"
session = seed.post(folder, "/api/session", {
    "title": "黑豆试用 · 问题与权限", "location": {"directory": str(folder)},
    "permissions": [{"action": "read", "resource": "*", "effect": "ask"}],
})["data"]
sid = session["id"]
seed.post(folder, f"/api/session/{sid}/form", {
    "title": "问题", "metadata": {"kind": "question"},
    "fields": [{"key": "q0", "type": "multiselect", "title": "周报重点",
                "description": "这份周报想突出哪些内容？",
                "options": [{"value": "进展", "label": "进展"}, {"value": "风险", "label": "风险"}],
                "custom": True}],
})
seed.post(folder, f"/api/session/{sid}/permission", {
    "action": "read", "resources": [str(folder / "示例周报.txt")],
    "metadata": {"input": {"filePath": str(folder / "示例周报.txt")}},
})
Path("cards-id.txt").write_text(sid, encoding="utf-8")
print(sid)
