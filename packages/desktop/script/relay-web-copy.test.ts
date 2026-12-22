import { expect, test } from "bun:test"
import { mkdtemp, mkdir, readFile, rm, writeFile, access } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { parseChecksums, shellQuote, stagingPath, swapScript, treeProblems } from "./relay-web-copy"

const sh = Bun.which("sh")

if (!sh) throw new Error("relay-web-copy.test.ts needs a POSIX sh on PATH (Git for Windows provides one).")

test.each([
  ["plain", "/home/ubuntu/oc-relay-web.a1B2c3"],
  ["with dots in a home", "/home/ubuntu.x/oc-relay-web.abcdef"],
])("accepts the mktemp output %s", (_, path) => {
  expect(stagingPath(`${path}\n`)).toBe(path)
})

test.each([
  ["empty", ""],
  ["root", "/"],
  ["not under a home", "/opt/oc-relay-web.abc123"],
  ["wrong template", "/home/ubuntu/relay.abc123"],
  ["parent traversal", "/home/ubuntu/../etc/oc-relay-web.abc123"],
  ["too few random characters", "/home/ubuntu/oc-relay-web.ab"],
])("refuses a staging path that is %s", (_, path) => {
  expect(() => stagingPath(path)).toThrow("unexpected staging directory")
})

test.each([
  ["plain", "/opt/www"],
  ["single quote", "/opt/it's"],
  ["spaces and symbols", "/opt/a b $HOME `x` \"y\""],
])("shellQuote passes %s through a shell unchanged", async (_, value) => {
  const proc = Bun.spawn([sh!, "-c", `printf %s ${shellQuote(value)}`], { stdout: "pipe" })
  const output = await new Response(proc.stdout).text()

  expect(await proc.exited).toBe(0)
  expect(output).toBe(value)
})

test.each([
  {
    name: "a new copy replaces the served one and leaves no leftovers",
    setup: { "upload/www/index.html": "new", "www/index.html": "old" },
    expect: { exit: 0, "www/index.html": "new", "upload/www/index.html": "new" },
  },
  {
    name: "a first publish creates the served copy",
    setup: { "upload/www/index.html": "new" },
    expect: { exit: 0, "www/index.html": "new" },
  },
  {
    name: "a failed copy stops with the served copy untouched",
    setup: { "www/index.html": "old" },
    expect: { exit: 1, "www/index.html": "old" },
  },
])("swap: $name", async ({ setup, expect: outcome }) => {
  const folder = await mkdtemp(join(tmpdir(), "relay-swap-"))

  try {
    for (const [path, content] of Object.entries(setup)) {
      await mkdir(join(folder, path, ".."), { recursive: true })
      await writeFile(join(folder, path), content)
    }

    const script = swapScript({ source: "upload/www", target: "www" })
    const proc = Bun.spawn([sh!, "-c", script], { cwd: folder, stdout: "pipe", stderr: "pipe" })

    expect(await proc.exited).toBe(outcome.exit)

    for (const [path, content] of Object.entries(outcome)) {
      if (path === "exit") continue
      expect(await readFile(join(folder, path), "utf8")).toBe(content)
    }

    await expect(access(join(folder, "www.next"))).rejects.toThrow()
    await expect(access(join(folder, "www.previous"))).rejects.toThrow()
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
})

test("parses sha256sum listings keyed by the path under the static root", () => {
  const hash = "a".repeat(64)

  expect(parseChecksums(`${hash}  ./index.html\n${hash}  ./assets/app.js\n`)).toEqual(
    new Map([
      ["index.html", hash],
      ["assets/app.js", hash],
    ]),
  )
  expect(() => parseChecksums("not a checksum line")).toThrow("Unexpected checksum line")
})

test.each([
  {
    name: "identical trees have no problems",
    local: { "index.html": "1", "a.js": "2" },
    remote: { "index.html": "1", "a.js": "2" },
    problems: [],
  },
  {
    name: "a changed file is reported",
    local: { "index.html": "1", "a.js": "2" },
    remote: { "index.html": "1", "a.js": "9" },
    problems: ["a.js"],
  },
  {
    name: "a missing file is reported",
    local: { "index.html": "1", "a.js": "2" },
    remote: { "index.html": "1" },
    problems: ["a.js"],
  },
  {
    name: "a file the upload does not hold is reported as extra",
    local: { "index.html": "1" },
    remote: { "index.html": "1", "old.map": "3" },
    problems: ["old.map (extra)"],
  },
])("tree compare: $name", ({ local, remote, problems }) => {
  expect(treeProblems(new Map(Object.entries(local)), new Map(Object.entries(remote)))).toEqual(problems)
})
