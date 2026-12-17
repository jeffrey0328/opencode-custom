import { afterAll, describe, expect, test } from "bun:test"
import { cp, mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises"
import path from "node:path"

// build-relay.ts prints its result as pure JSON on stdout, and packages/desktop/script/release-build.ts
// parses exactly that stdout. The vite build log must stay on stderr instead, or the release build fails
// to parse it. These tests run the real scripts against a stub app build (no vite) and pin that split.

const cli = path.resolve(import.meta.dir, "..")
const roots: string[] = []

afterAll(async () => {
  await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })))
})

// A sandbox mirroring the real packages layout (packages/cli scripts, packages/app build) so the
// copied scripts resolve ../src and ../../app into it, plus a stub `bun run build` that logs to both
// streams and writes a fake dist, so buildRelayBundle runs its real code path against it.
async function sandbox() {
  const root = await mkdtemp(path.join(import.meta.dir, ".build-relay-"))
  roots.push(root)
  const cliDir = path.join(root, "packages", "cli")
  await mkdir(path.join(cliDir, "script"), { recursive: true })
  for (const name of ["build-relay.ts", "app-assets.ts", "files.ts"]) {
    await cp(path.join(cli, "script", name), path.join(cliDir, "script", name))
  }
  await mkdir(path.join(cliDir, "src"))
  await cp(path.join(cli, "src", "app-archive.ts"), path.join(cliDir, "src", "app-archive.ts"))
  const app = path.join(root, "packages", "app")
  await mkdir(app)
  await writeFile(
    path.join(app, "package.json"),
    JSON.stringify({ name: "relay-contract-app", private: true, scripts: { build: "bun ./build-stub.ts" } }),
  )
  await writeFile(
    path.join(app, "build-stub.ts"),
    `import { mkdir, writeFile } from "node:fs/promises"
console.log("STUB_BUILD_STDOUT_LINE")
console.error("STUB_BUILD_STDERR_LINE")
await mkdir("dist", { recursive: true })
await writeFile("dist/index.html", "<html><body>relay</body></html>")
if (process.env.STUB_BUILD_EXIT) process.exit(Number(process.env.STUB_BUILD_EXIT))
`,
  )
  return root
}

async function runBuildRelay(root: string, env: Record<string, string> = {}) {
  const proc = Bun.spawn(
    ["bun", path.join(root, "packages", "cli", "script", "build-relay.ts"), `--outdir=${path.join(root, "out")}`],
    {
      cwd: root,
      env: { ...process.env, OPENCODE_VERSION: "0.0.0", ...env },
      stdout: "pipe",
      stderr: "pipe",
    },
  )
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ])
  return { stdout, stderr, exitCode }
}

describe("build-relay stdout contract", () => {
  // Each case spawns two bun processes (build-relay.ts, which itself runs the stub `bun run build`),
  // and cold Windows process start blows past Bun's 5000ms default, so each gets a 30s budget.
  test("keeps stdout pure JSON and forwards the build log to stderr", async () => {
    const root = await sandbox()
    const { stdout, stderr, exitCode } = await runBuildRelay(root)

    expect(stderr).toContain("STUB_BUILD_STDOUT_LINE")
    expect(stderr).toContain("STUB_BUILD_STDERR_LINE")
    expect(exitCode).toBe(0)
    // The regression: build log leaking into stdout makes the release build's JSON.parse fail.
    expect(stdout).not.toContain("STUB_BUILD")
    const web = JSON.parse(stdout)
    expect(Object.keys(web).sort()).toEqual(["bundle", "manifest", "static"])
    expect(await Bun.file(web.bundle).exists()).toBe(true)
    expect((await readdir(web.static)).length).toBeGreaterThan(0)
    const manifest = await Bun.file(web.manifest).json()
    expect(manifest).toMatchObject({ version: "0.0.0", bundle: "web-0.0.0.bin" })
    expect(manifest.sha256).toMatch(/^[0-9a-f]{64}$/)
  }, 30_000)

  test("fails with the build log on stderr when the build exits non-zero", async () => {
    const root = await sandbox()
    const { stdout, stderr, exitCode } = await runBuildRelay(root, { STUB_BUILD_EXIT: "1" })

    expect(stderr).toContain("STUB_BUILD_STDOUT_LINE")
    expect(exitCode).not.toBe(0)
    expect(stdout).toBe("")
  }, 30_000)
})