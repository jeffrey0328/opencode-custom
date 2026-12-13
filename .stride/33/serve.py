"""Isolated sample server for the settings preview; no real backend."""
import importlib.util
import json
import os
import sys
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
os.environ["BEAN30_BUILD"] = os.environ.get("BEAN33_BUILD", str(Path(os.environ["TEMP"]) / "opencode" / "bean33-build"))
spec = importlib.util.spec_from_file_location("bean30", HERE.parent / "30" / "serve.py")
base = importlib.util.module_from_spec(spec)
spec.loader.exec_module(base)

ARCHIVED = [
    {**base.SESSIONS[0], "id": "ses_archived_0", "title": "启动画面历史方案",
     "time": {**base.SESSIONS[0]["time"], "archived": base.NOW}},
    {**base.SESSIONS[3], "id": "ses_archived_1", "title": "品牌图标旧版本",
     "time": {**base.SESSIONS[3]["time"], "archived": base.NOW - 1000}},
]
PROVIDERS = [
    dict(id="anthropic", name="Anthropic", package="@ai-sdk/anthropic", activation="enabled"),
    dict(id="openai", name="OpenAI", package="@ai-sdk/openai", activation="enabled"),
]
MODELS = [
    {**base.MODEL, "id": model, "modelID": model, "providerID": provider, "name": name}
    for provider, model, name in [
        ("anthropic", "claude-sonnet", "Claude Sonnet"),
        ("anthropic", "claude-haiku", "Claude Haiku"),
        ("openai", "gpt-5", "GPT-5"),
        ("openai", "gpt-5-mini", "GPT-5 mini"),
    ]
]
INTEGRATIONS = [
    dict(id=id, name=name, methods=[dict(type="key", label="API Key")], connections=[])
    for id, name in [("anthropic", "Anthropic"), ("openai", "OpenAI"), ("google", "Google"),
                     ("openrouter", "OpenRouter"), ("groq", "Groq")]
]
SHELL = "C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe"

class Handler(base.Handler):
    def do_GET(self):
        url = urlsplit(self.path)
        if url.path == "/api/session" and "archived=true" in url.query:
            query = parse_qs(url.query).get("search", [""])[0].casefold()
            return self.reply(dict(data=[item for item in ARCHIVED if query in item["title"].casefold()], cursor={}))
        if url.path == "/api/provider":
            return self.reply(dict(location=base.LOCATION, data=PROVIDERS))
        if url.path == "/api/model":
            return self.reply(dict(location=base.LOCATION, data=MODELS))
        if url.path == "/api/model/default":
            return self.reply(dict(location=base.LOCATION, data=MODELS[0]))
        if url.path == "/api/integration":
            return self.reply(dict(location=base.LOCATION, data=INTEGRATIONS))
        if url.path == "/api/config/shell":
            return self.reply([dict(path=SHELL, name="PowerShell", acceptable=True)])
        if url.path == "/api/config":
            return self.reply([dict(type="document", path="C:/demo/opencode.json", info=dict(shell=SHELL))])
        return super().do_GET()

    def do_PATCH(self):
        url = urlsplit(self.path)
        body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", "0"))) or b"{}")
        if url.path.startswith("/api/session/"):
            session = next((item for item in ARCHIVED if item["id"] == url.path.rsplit("/", 1)[-1]), None)
            if session is not None:
                session["time"].update(body.get("time", {}))
                if body.get("archived") is False:
                    session["time"].pop("archived", None)
                    ARCHIVED.remove(session)
                    base.SESSIONS.append(session)
                self.send_response(204)
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
        return self.reply({})

if __name__ == "__main__":
    index = base.ROOT / "e2e/utils/windows-menu.html"
    text = index.read_text(encoding="utf8")
    seed = """<script>
    localStorage.setItem('opencode.global.dat:server', JSON.stringify({usedProjectIDs:{local:['proj_0','proj_1','proj_2']}}));
    localStorage.setItem('opencode.global.dat:language', JSON.stringify({locale:'zh'}));
    </script>"""
    if "usedProjectIDs" not in text:
        index.write_text(text.replace("<head>", "<head>" + seed), encoding="utf8")
    ThreadingHTTPServer(("127.0.0.1", int(os.environ.get("BEAN33_PORT", 4396))), Handler).serve_forever()
