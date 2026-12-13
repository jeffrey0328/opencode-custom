import native from "../32/native-vite.config"
import path from "node:path"
import { readFileSync } from "node:fs"

export default async (env: Parameters<typeof native>[0]) => {
  const config = await native(env)
  const root = process.env.OPENCODE_DESKTOP_TEST_ROOT!
  const fixture = path.resolve(root, "../relay34")
  const entry = readFileSync(path.join(fixture, "entry"), "utf8")
  if (!/^http:\/\/127\.0\.0\.1:\d+\/opencode\/$/.test(entry)) throw Error("Isolated relay required")
  config.main.plugins.push({
    name: "isolated-pairing",
    enforce: "pre",
    transform(source: string, id: string) {
      const file = id.replaceAll("\\", "/")
      if (!file.endsWith("/pairing/main.ts")) return
      const code = source.replace(/https:\/\/[^"]+\/opencode\//, entry)
        .replace('join(homedir(), ".local", "share", "opencode-phone", "device.key")', JSON.stringify(path.join(fixture, "owner.key")))
        .replace("name: hostname()", 'name: "书房笔记本"')
      if (!code.includes(entry) || !code.includes("owner.key")) throw Error("Fixture substitution failed")
      return code
    },
  })
  return config
}
