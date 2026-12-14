// Run from the repository root after the prerequisite changes have landed.
// This calls the real release build, including its unpacked-app smoke test.
import { cp, mkdir, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { buildRelease } from "../../packages/desktop/script/release-build"

const slot = process.env.BEAN35_BUILD_SLOT ?? "preview-ship5"

if (!/^preview(?:-[a-z0-9]+)*$/.test(slot)) throw new Error("Invalid isolated build directory name.")

const root = resolve(import.meta.dir, slot)
const unpacked = join(root, "win-unpacked")
const inventory = resolve(import.meta.dir, "build_tree.py")

// Exclusive creation prevents a second run from overwriting a trial in use.
await mkdir(root)
// Keep the packaging run away from inherited application settings, credentials and proxies.
// release-build replaces the self-check launch environment itself; this covers the build tooling that runs first.
for (const key of Object.keys(process.env)) {
  if (/^(OPENCODE_|ELECTRON_|XDG_)|TOKEN|PASSWORD|SECRET|API_KEY|CREDENTIAL|PROXY/i.test(key)) delete process.env[key]
}
process.env.ProgramData = join(root, "build-program-data")
await mkdir(process.env.ProgramData)
// Use the same public update directory as ship, without invoking any publisher.
const config = await Bun.file(resolve(import.meta.dir, "../../packages/desktop/script/local.md")).text()
const feed = new URL(config.match(/^\s*UPDATE_SITE_FEED=(.+)$/m)?.[1]?.trim() ?? "")
if (feed.protocol !== "https:" || feed.username || feed.password || feed.search || feed.hash)
  throw new Error("Expected the desktop HTTPS update directory.")
const built = await buildRelease({ feed: feed.href.endsWith("/") ? feed.href : `${feed.href}/` })
const source = join(built.output, "win-unpacked")
const sourceManifest = join(root, "source-tree.json")
const copyManifest = join(root, "copy-tree.json")

async function scan(tree: string, manifest: string) {
  const result = Bun.spawn(["python", inventory, "record", tree, manifest], { stdout: "inherit", stderr: "inherit" })
  if ((await result.exited) !== 0) throw new Error(`构建目录检查失败：${tree}`)
}

await scan(source, sourceManifest)
await cp(source, unpacked, { recursive: true, errorOnExist: true, force: false })
await scan(unpacked, copyManifest)
if ((await Bun.file(sourceManifest).text()) !== (await Bun.file(copyManifest).text()))
  throw new Error("复制后的试用程序与原始构建不一致；保留现场供检查。")
if ((await Bun.file(join(unpacked, "resources", "opencode-cli.version")).text()).trim() !== built.version)
  throw new Error("试用程序的命令行版本与构建版本不一致。")

const installer = Bun.file(built.installer)
const hash = new Bun.CryptoHasher("sha256")
hash.update(await installer.arrayBuffer())
await writeFile(
  join(root, "build.json"),
  JSON.stringify(
    {
      version: built.version,
      source,
      installer: built.installer,
      installerSha256: hash.digest("hex"),
      sourceManifest,
      copyManifest,
    },
    null,
    2,
  ),
  { flag: "wx" },
)
console.log(`试用构建已准备：${unpacked}\n版本：${built.version}\n原始输出：${built.output}`)
