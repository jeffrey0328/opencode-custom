"""Isolated #31 desktop fixture; only listens on 127.0.0.1:4363."""
import importlib.util
import json
import os
import queue
import sys
import time
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
os.environ["BEAN30_BUILD"] = str(Path(os.environ["TEMP"]) / "opencode" / "bean31-build")
spec = importlib.util.spec_from_file_location("bean30", HERE.parent / "30" / "serve.py")
base = importlib.util.module_from_spec(spec)
spec.loader.exec_module(base)
SESSION = "ses_demo_0"
DIRECTORY = base.LOCATION["directory"]
FORM = dict(id="frm_demo", sessionID=SESSION, title="启动效果", metadata={"kind": "question"}, fields=[
    dict(key="q0", type="string", title="先看哪一端的启动效果？", options=[
        dict(value="both", label="手机和电脑一起看", description="对比两端节奏"),
        dict(value="phone", label="只看手机端"), dict(value="desktop", label="只看电脑端")], custom=True),
    dict(key="q1", type="multiselect", title="还需要展示哪些内容？", options=[
        dict(value="logo", label="黑豆标志"), dict(value="motion", label="启动动画")], custom=True),
])
PERMISSION = dict(id="perm_demo", sessionID=SESSION, action="read", resources=["C:/OpenCode/0/设计说明.md"],
                  metadata={}, save=["C:/OpenCode/0/*"])
MODE = os.environ.get("BEAN31_MODE", "both")
PENDING = {"form": MODE in ("both", "question"), "permission": MODE in ("both", "permission")}
SUBSCRIBERS = []
MESSAGES = [
    dict(id="msg_demo_user", type="user", text="银灰磨砂的版本，保留现在的首页。", time=dict(created=base.NOW-30000)),
    dict(id="msg_demo_assistant", type="assistant", agent="build",
         model=dict(providerID="demo-provider", id="demo"),
         content=[dict(type="text", text="两半黑豆沿斜线合拢，标志淡出后露出当前首页。\n\n手机上标志和名称上下排列，电脑上左右排列。两端采用相同的动作节奏。")],
         finish="stop", time=dict(created=base.NOW-29000, completed=base.NOW-25000)),
]
MODELS = [
    {**base.MODEL, "variants": [dict(id="low", settings={}), dict(id="medium", settings={}), dict(id="high", settings={})]},
    {**base.MODEL, "id": "simple", "modelID": "simple", "providerID": "other-provider", "name": "简洁模型", "variants": []},
]
PROVIDERS = [
    dict(id="demo-provider", name="示例供应商", package="demo-provider", activation="enabled"),
    dict(id="other-provider", name="另一家供应商", package="other-provider", activation="enabled"),
]

def emit(kind, data):
    event = dict(id=f"evt_{time.time_ns()}", created=int(time.time()*1000), type=kind,
                 location=dict(directory=DIRECTORY), data=data)
    for subscriber in list(SUBSCRIBERS):
        subscriber.put(event)

class Handler(base.Handler):
    def do_GET(self):
        path = urlsplit(self.path).path
        if path == "/api/event":
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            subscriber = queue.Queue()
            SUBSCRIBERS.append(subscriber)
            try:
                self.wfile.write(b'data: {"id":"evt_connected","type":"server.connected","data":{}}\n\n')
                self.wfile.flush()
                while True:
                    try:
                        event = subscriber.get(timeout=10)
                        wire = f"data: {json.dumps(event, ensure_ascii=False)}\n\n".encode()
                    except queue.Empty:
                        wire = b": keepalive\n\n"
                    self.wfile.write(wire)
                    self.wfile.flush()
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                pass
            finally:
                SUBSCRIBERS.remove(subscriber)
            return
        if path == "/api/form":
            return self.reply(dict(location=base.LOCATION, data=[FORM] if PENDING["form"] else []))
        if path == "/api/permission/request":
            return self.reply(dict(location=base.LOCATION, data=[PERMISSION] if PENDING["permission"] else []))
        if path == f"/api/session/{SESSION}/permission":
            return self.reply(dict(data=[PERMISSION] if PENDING["permission"] else []))
        if path == f"/api/session/{SESSION}/form":
            return self.reply(dict(data=[FORM] if PENDING["form"] else []))
        if path == f"/api/session/{SESSION}/message":
            return self.reply(dict(data=list(reversed(MESSAGES)), cursor={}))
        if path == "/api/provider":
            return self.reply(dict(location=base.LOCATION, data=PROVIDERS))
        if path == "/api/model":
            return self.reply(dict(location=base.LOCATION, data=MODELS))
        if path == "/api/model/default":
            return self.reply(dict(location=base.LOCATION, data=MODELS[0]))
        if path == "/api/experimental/usage/limits":
            return self.reply(dict(location=base.LOCATION, data=None))
        return super().do_GET()

    def do_POST(self):
        path = urlsplit(self.path).path
        if path in (f"/api/session/{SESSION}/form/frm_demo/reply", f"/api/session/{SESSION}/permission/perm_demo/reply"):
            body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", "0"))) or b"{}")
            if "/form/" in path:
                PENDING["form"] = False
                emit("form.replied", dict(sessionID=SESSION, id=FORM["id"], answer=body.get("answer", {})))
            else:
                PENDING["permission"] = False
                emit("permission.replied", dict(sessionID=SESSION, requestID=PERMISSION["id"], reply=body.get("decision", "once")))
            self.send_response(204)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        return super().do_POST()

if __name__ == "__main__":
    index = base.ROOT / "e2e/utils/windows-menu.html"
    text = index.read_text(encoding="utf8")
    seed = """<script>
      localStorage.setItem('opencode.global.dat:server', JSON.stringify({usedProjectIDs:{local:['proj_0','proj_1','proj_2']}}));
      localStorage.setItem('opencode.global.dat:language', JSON.stringify({locale:'zh'}));
    </script>"""
    if "usedProjectIDs" not in text:
        index.write_text(text.replace("<head>", "<head>" + seed), encoding="utf8")
    ThreadingHTTPServer(("127.0.0.1", 4363), Handler).serve_forever()
