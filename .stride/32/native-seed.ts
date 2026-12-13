import { readFile } from "node:fs/promises"
import path from "node:path"
import { Session } from "../../packages/schema/src/session"

const root = process.argv[2]
if (!root || !path.isAbsolute(root)) throw new Error("Provide the isolated test root")
const file = path.join(root, "desktop", "opencode", "service-local.json")
const info = JSON.parse(await readFile(file, "utf8")) as { url: string; password?: string }
const url = new URL(info.url)
if (!["127.0.0.1", "localhost"].includes(url.hostname)) throw new Error("The service is not loopback")
const headers = {
  "content-type": "application/json",
  ...(info.password ? { authorization: `Basic ${Buffer.from(`opencode:${info.password}`).toString("base64")}` } : {}),
}
async function request(route: string, body?: unknown) {
  const response = await fetch(new URL(route, url), {
    method: body ? "POST" : "GET",
    headers,
    body: body ? JSON.stringify(body) : undefined,
  })
  if (!response.ok) throw new Error(`${route}: HTTP ${response.status} ${await response.text()}`)
  return response.json()
}
const project = path.join(root, "project")
const template = await request("/api/session", { title: "示例模板", location: { directory: project } })
const now = Date.now()
const imported = await request("/api/experimental/session/import", {
  info: { ...template.data, id: Session.ID.create(), title: "网页批注示例对话" },
  location: { directory: project },
  messages: [
    { id: `msg_user_${now}`, type: "user", text: "请查看示例网页并引用页面内容。", time: { created: now - 2000 } },
    {
      id: `msg_assistant_${now}`, type: "assistant", agent: "build",
      model: { providerID: "demo", id: "offline" },
      content: [{ type: "text", text: "可以选择页面元素，添加批注后带回对话。" }],
      finish: "stop", time: { created: now - 1000, completed: now },
    },
  ],
})
const messages = await request(`/api/session/${imported.data.id}/message`)
if (messages.data.length !== 2) throw new Error("Imported messages not found")
console.log(`真实后台已建立示例项目会话：${imported.data.id}，两条示例消息。`)
