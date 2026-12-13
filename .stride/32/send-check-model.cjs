const http = require("node:http")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const assert = require("node:assert/strict")

function start(root, port) {
  const page = fs.readFileSync(path.join(__dirname, "native-page.html"))
  const server = http.createServer(async (req, res) => {
    if (req.method === "GET" && (req.url === "/" || req.url === "/next")) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" })
      return res.end(req.url === "/" ? page : "<title>Second page</title><h1>Second page</h1>")
    }
    if (req.method !== "POST" || req.url !== "/v1/chat/completions") {
      res.writeHead(404)
      return res.end()
    }
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    let body
    try {
      body = JSON.parse(Buffer.concat(chunks).toString("utf8"))
    } catch {
      res.writeHead(400)
      return res.end("invalid JSON")
    }
    if (body.model !== "local-test" || !Array.isArray(body.messages)) {
      res.writeHead(400)
      return res.end("unexpected model or messages")
    }
    fs.appendFileSync(path.join(root, "model-requests.jsonl"), JSON.stringify(body) + "\n")
    const lastUser = body.messages.filter((message) => message.role === "user").at(-1)
    const response = `本地假模型已收到：${typeof lastUser?.content === "string" ? lastUser.content : JSON.stringify(lastUser?.content ?? "")}`
    if (!body.stream) {
      res.writeHead(200, { "content-type": "application/json" })
      return res.end(JSON.stringify({ id: "local-1", object: "chat.completion", created: 1, model: "local-test", choices: [{ index: 0, message: { role: "assistant", content: response }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }))
    }
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" })
    for (const choice of [
      { index: 0, delta: { role: "assistant", content: response }, finish_reason: null },
      { index: 0, delta: {}, finish_reason: "stop" },
    ]) {
      res.write(`data: ${JSON.stringify({ id: "local-1", object: "chat.completion.chunk", created: 1, model: "local-test", choices: [choice] })}\n\n`)
    }
    return res.end("data: [DONE]\n\n")
  })
  return new Promise((resolve, reject) => {
    server.once("error", reject)
    server.listen(port, "127.0.0.1", () => resolve(server))
  })
}

module.exports = { start }

if (require.main === module) {
  ;(async () => {
    if (process.argv[2] !== "--self-test") throw Error("Use --self-test")
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "send-check-model-"))
    const server = await start(root, 0)
    try {
      const url = `http://127.0.0.1:${server.address().port}`
      const request = { model: "local-test", messages: [{ role: "user", content: "独立服务回显自测" }], stream: true }
      const response = await fetch(`${url}/v1/chat/completions`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(request) })
      assert.equal(response.status, 200)
      assert.match(await response.text(), /本地假模型已收到：独立服务回显自测/)
      assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, "model-requests.jsonl"), "utf8")), request)
      const plain = await fetch(`${url}/v1/chat/completions`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...request, stream: false }) })
      assert.equal((await plain.json()).choices[0].message.content, "本地假模型已收到：独立服务回显自测")
      const page = await fetch(url)
      assert.match(await page.text(), /本地网页批注示例/)
      console.log(`独立假模型流式响应、请求记录和本地网页通过；目录：${root}`)
    } finally {
      server.close()
    }
  })().catch((error) => { console.error(error); process.exitCode = 1 })
}
