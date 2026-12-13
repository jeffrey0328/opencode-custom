import { spawn } from "node:child_process"
import { readFile } from "node:fs/promises"
import { mkdirSync, readdirSync, realpathSync, symlinkSync } from "node:fs"
import { createServer } from "node:http"
import path from "node:path"
import { fileURLToPath } from "node:url"

const [root, debug, port] = process.argv.slice(2)
if (!root || !debug || !port || process.env.OPENCODE_DESKTOP_TEST_ROOT !== root) throw new Error("Invalid isolated root")
const here = path.dirname(fileURLToPath(import.meta.url))
const modules = path.resolve("node_modules")
const links = path.join(root, "node_modules")
mkdirSync(links)
for (const name of readdirSync(modules)) {
  if (name.startsWith(".")) continue
  if (name.startsWith("@")) {
    mkdirSync(path.join(links, name))
    for (const member of readdirSync(path.join(modules, name))) {
      symlinkSync(realpathSync(path.join(modules, name, member)), path.join(links, name, member), "junction")
    }
    continue
  }
  symlinkSync(realpathSync(path.join(modules, name)), path.join(links, name), "junction")
}
const page = await readFile(path.join(here, "native-page.html"))
const server = createServer((req, res) => {
  res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" })
  res.end(req.url === "/next" ? "<meta charset=utf-8><title>第二页</title><h1>导航成功：第二页</h1><a href=/>返回示例</a>" : page)
})
server.listen(Number(port), "127.0.0.1")
const child = spawn("node", [
  path.resolve("node_modules/electron-vite/bin/electron-vite.js"), "dev",
  "--config", path.join(here, process.env.BEAN_DEVICE_FIXTURE === "1" ? "../34/native-vite.config.ts" : "native-vite.config.ts"), "--outDir", path.join(root, "out"),
], { env: process.env, stdio: "inherit" })
console.log(`隔离根目录: ${root}\n调试端口: ${debug}\n示例网页: http://127.0.0.1:${port}/`)
child.on("exit", (code) => { server.close(); process.exitCode = code ?? 1 })
