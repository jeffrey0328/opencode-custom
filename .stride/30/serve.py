"""Serve the compiled Windows desktop fixture and isolated sample API on port 4333."""
import json
import os
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

ROOT = Path(os.environ.get("BEAN30_BUILD", str(Path(os.environ["TEMP"]) / "bean30build")))
NOW = int(time.time() * 1000)
PROJECTS = [
    dict(id=f"proj_{i}", name=name, worktree=f"C:/OpenCode/{i}", canonical=f"C:/OpenCode/{i}",
         vcs="git", sandboxes=[], time=dict(created=NOW, updated=NOW, active=NOW-i*1000))
    for i, name in enumerate(["黑豆", "设计工作室", "旅行手记"])
]
LOCATION = dict(directory=PROJECTS[0]["worktree"], project=dict(id="proj_0", directory=PROJECTS[0]["worktree"], canonical=PROJECTS[0]["worktree"]))
MODEL = dict(id="demo", modelID="demo", providerID="demo-provider", name="示例模型",
             capabilities=dict(tools=True, input=["text"], output=["text"]), variants=[],
             time=dict(released=NOW), cost=[dict(input=0, output=0, cache=dict(read=0, write=0))],
             status="active", enabled=True, limit=dict(context=200000, output=32000))
AGENT = dict(id="build", name="Build", mode="primary", hidden=False,
             request=dict(settings={}, headers={}, body={}), permissions=[])
SESSIONS = [
    dict(id=f"ses_demo_{i}", slug=f"demo-{i}", title=title, projectID=f"proj_{p}",
         directory=PROJECTS[p]["worktree"], location=dict(directory=PROJECTS[p]["worktree"]),
         time=dict(created=NOW-i*60000, updated=NOW-i*60000), agent="build", cost=0,
         tokens=dict(input=0, output=0, reasoning=0, cache=dict(read=0, write=0)))
    for i, (title, p) in enumerate([("手机和电脑的启动画面", 0), ("多设备连接方案", 0), ("优化对话输入框", 0), ("品牌图标的细节", 1), ("京都散步路线", 2)])
]

class Handler(SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, *_):
        pass

    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Content-Security-Policy", "connect-src 'self' data: blob:")
        super().end_headers()

    def reply(self, value):
        data = json.dumps(value, ensure_ascii=False).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        self.rfile.read(int(self.headers.get("Content-Length", "0")))
        self.reply({"output": None} if "/rpc/" in self.path else {})

    def do_GET(self):
        url = urlsplit(self.path)
        if "/api/" in url.path:
            route = url.path.split("/api/")[1]
            directory = parse_qs(url.query).get("location[directory]", [LOCATION["directory"]])[0] or LOCATION["directory"]
            project = next((item for item in PROJECTS if item["worktree"] == directory), PROJECTS[0])
            location = dict(directory=directory, project=dict(id=project["id"], directory=project["worktree"], canonical=project["canonical"]))
            if route == "event":
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream")
                self.send_header("Cache-Control", "no-cache")
                self.end_headers()
                try:
                    self.wfile.write(b'data: {"id":"evt_demo","type":"server.connected","data":{}}\n\n')
                    self.wfile.flush()
                    while True:
                        time.sleep(10)
                        self.wfile.write(b": keepalive\n\n")
                        self.wfile.flush()
                except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                    pass
                return
            return self.reply({
                "info": dict(version="2.4.9", hostname="工作电脑", urls=[], pid=1, paths=dict(tmp="/demo")),
                "location": location,
                "config": [],
                "agent": dict(location=location, data=[AGENT]),
                "provider": dict(location=location, data=[dict(id="demo-provider", name="示例供应商", package="demo-provider", activation="enabled")]),
                "model": dict(location=location, data=[MODEL]),
                "model/default": dict(location=location, data=MODEL),
                "experimental/flag": dict(location=location, data={}),
                "vcs": dict(location=location, data={"branch": {"current": "main", "default": "main"}}),
                "mcp/resource": dict(location=location, data=dict(resources=[], templates=[])),
                "project": PROJECTS,
                "worktree": [],
                "session": dict(data=SESSIONS if "parentID=null" in url.query else [], cursor={}),
                "session/active": dict(data={}),
                **{f"session/{item['id']}": dict(data=item) for item in SESSIONS},
            }.get(route, dict(location=location, data=[], cursor={})))
        return super().do_GET()

if __name__ == "__main__":
    index = ROOT / "e2e/utils/windows-menu.html"
    text = index.read_text(encoding="utf8")
    seed = """<script>
    localStorage.setItem('opencode.global.dat:server', JSON.stringify({usedProjectIDs:{local:['proj_0','proj_1','proj_2']}}));
    localStorage.setItem('opencode.global.dat:language', JSON.stringify({locale:'zh'}));
    if (location.search.includes('dark=1')) { localStorage.setItem('opencode-theme-id','oc-2'); localStorage.setItem('opencode-color-scheme','dark'); }
    </script>"""
    if "usedProjectIDs" not in text:
        index.write_text(text.replace("<head>", "<head>" + seed), encoding="utf8")
    ThreadingHTTPServer(("127.0.0.1", 4333), Handler).serve_forever()
