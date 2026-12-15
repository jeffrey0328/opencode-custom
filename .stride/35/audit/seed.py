"""Seed the isolated audit dev service with the prototype's projects, conversations and the two request cards."""
import base64
import json
import subprocess
import sys
from pathlib import Path
from urllib.parse import quote
from urllib.request import ProxyHandler, Request, build_opener

HOME = Path(r"C:\bean-audit-dev")
REG = json.loads((HOME / "desktop" / "opencode" / "service-local.json").read_text(encoding="utf-8-sig"))
assert REG["url"].startswith("http://127.0.0.1:")

ROWS = [
    ("黑豆", "手机和电脑的启动画面"),
    ("黑豆", "多设备连接方案"),
    ("黑豆", "优化对话输入框"),
    ("设计工作室", "品牌图标的细节"),
    ("设计工作室", "整理本周反馈"),
    ("旅行手记", "京都散步路线"),
    ("旅行手记", "街巷摄影清单"),
]


def post(directory, route, body=None):
    headers = {
        "content-type": "application/json",
        "authorization": "Basic " + base64.b64encode(("opencode:" + REG["password"]).encode()).decode(),
        "x-opencode-directory": quote(str(directory), safe=""),
    }
    data = None if body is None else json.dumps(body, ensure_ascii=False).encode("utf-8")
    req = Request(REG["url"] + route, data=data, headers=headers, method="GET" if body is None else "POST")
    with build_opener(ProxyHandler({})).open(req, timeout=15) as response:
        return None if response.status == 204 else json.load(response)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    out = {}
    for project, title in reversed(ROWS):
        folder = HOME / "projects" / project
        if not (folder / ".git").exists():
            folder.mkdir(parents=True, exist_ok=True)
            (folder / "README.md").write_text(f"# {project}\n", encoding="utf-8")
            subprocess.run(["git", "init", "-q", "-b", "main"], cwd=folder, check=True)
            subprocess.run(["git", "add", "README.md"], cwd=folder, check=True)
            # Distinct trees give distinct root commits, which name distinct projects.
            subprocess.run(["git", "-c", "user.name=audit", "-c", "user.email=audit@example.invalid",
                            "commit", "-q", "-m", "init " + project], cwd=folder, check=True)
        session = post(folder, "/api/session", {"title": title, "location": {"directory": str(folder)}})["data"]
        out[title] = session["id"]
    folder = HOME / "projects" / "黑豆"
    report = folder / "示例周报.txt"
    report.write_text("试用周报：本周完成示例工作，下周关注风险。\n", encoding="utf-8")
    session = post(folder, "/api/session", {
        "title": "黑豆试用 · 问题与权限", "location": {"directory": str(folder)},
        "permissions": [{"action": "read", "resource": "*", "effect": "ask"}],
    })["data"]
    sid = session["id"]
    post(folder, f"/api/session/{sid}/form", {
        "title": "问题", "metadata": {"kind": "question"},
        "fields": [{"key": "q0", "type": "multiselect", "title": "周报重点",
                    "description": "这份周报想突出哪些内容？",
                    "options": [{"value": "进展", "label": "进展"}, {"value": "风险", "label": "风险"}],
                    "custom": True}],
    })
    post(folder, f"/api/session/{sid}/permission", {
        "action": "read", "resources": [str(report)], "metadata": {"input": {"filePath": str(report)}},
    })
    out["cards"] = sid
    (Path(__file__).parent / "seed-dev.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps(out, ensure_ascii=False, indent=1))
