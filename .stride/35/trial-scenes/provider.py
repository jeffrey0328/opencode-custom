import json
import sys
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


MODELS = {
    "bean-chat": {"name": "黑豆对话", "context_length": 32768, "max_output_tokens": 4096},
    "bean-fast": {"name": "黑豆快速", "context_length": 16384, "max_output_tokens": 2048},
}
KEYS = {"Bearer bean-test-a": "测试连接 A", "Bearer bean-test-b": "测试连接 B"}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def respond(self, status, body):
        data = json.dumps(body, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def authorized(self):
        connection = KEYS.get(self.headers.get("Authorization"))
        if connection is None:
            self.respond(401, {"error": {"message": "无效的测试密钥", "type": "authentication_error"}})
        return connection

    def do_GET(self):
        if self.path == "/health":
            self.respond(200, {"service": "bean35-dual"})
            return
        if self.path != "/v1/models":
            self.respond(404, {"error": {"message": "路径不存在"}})
            return
        if not self.authorized():
            return
        self.respond(200, {"object": "list", "data": [
            {"id": model, "object": "model", "created": 0, "owned_by": "bean-test", **details}
            for model, details in MODELS.items()
        ]})

    def do_POST(self):
        if self.path != "/v1/chat/completions":
            self.respond(404, {"error": {"message": "路径不存在"}})
            return
        connection = self.authorized()
        if not connection:
            return
        try:
            body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", "0"))))
            model = body.get("model")
        except (ValueError, UnicodeDecodeError, AttributeError):
            self.respond(400, {"error": {"message": "请求格式无效"}})
            return
        if not isinstance(model, str) or model not in MODELS:
            self.respond(404, {"error": {"message": "模型不存在", "type": "invalid_request_error"}})
            return
        content = f"这是模拟回复，当前使用{connection}，模型为{MODELS[model]['name']}（{model}）。"
        common = {"id": "chatcmpl-" + uuid.uuid4().hex, "created": int(time.time()), "model": model}
        if not body.get("stream"):
            self.respond(200, {**common, "object": "chat.completion", "choices": [
                {"index": 0, "message": {"role": "assistant", "content": content}, "finish_reason": "stop"}
            ], "usage": {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0}})
            return
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "close")
        self.end_headers()
        for delta, finish in [({"role": "assistant", "content": content}, None), ({}, "stop")]:
            chunk = {**common, "object": "chat.completion.chunk", "choices": [
                {"index": 0, "delta": delta, "finish_reason": finish}
            ]}
            self.wfile.write(("data: " + json.dumps(chunk, ensure_ascii=False) + "\n\n").encode("utf-8"))
            self.wfile.flush()
        self.wfile.write(b"data: [DONE]\n\n")
        self.wfile.flush()
        self.close_connection = True


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 48635
    with ThreadingHTTPServer(("127.0.0.1", port), Handler) as server:
        server.serve_forever()
