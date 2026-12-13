import { spawn } from "node:child_process"
import { mkdirSync, readdirSync, realpathSync, symlinkSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { createRequire } from "node:module"

const root = process.argv[2]
if (!root || !path.isAbsolute(root) || process.env.OPENCODE_DESKTOP_TEST_ROOT !== root) throw new Error("Invalid isolated root")
const here = path.dirname(fileURLToPath(import.meta.url))
const modules = path.resolve("node_modules")
const links = path.join(root, "node_modules")
mkdirSync(links)
for (const name of readdirSync(modules)) {
  if (name.startsWith(".")) continue
  if (name.startsWith("@")) {
    mkdirSync(path.join(links, name))
    for (const member of readdirSync(path.join(modules, name))) symlinkSync(realpathSync(path.join(modules, name, member)), path.join(links, name, member), "junction")
    continue
  }
  symlinkSync(realpathSync(path.join(modules, name)), path.join(links, name), "junction")
}
const model = createRequire(import.meta.url)("./send-check-model.cjs")
const server = await model.start(root, 6469)
const child = spawn("node", [
  path.resolve("node_modules/electron-vite/bin/electron-vite.js"), "dev",
  "--config", path.join(here, "send-check-vite.config.ts"), "--outDir", path.join(root, "out"),
], { env: process.env, stdio: "inherit" })
console.log(`Test root: ${root}; CDP 6468; model and page 6469; renderer 6470`)
child.on("error", (error) => { console.error(error); server.close(); process.exitCode = 1 })
child.on("exit", (code) => { server.close(); process.exitCode = code ?? 1 })
