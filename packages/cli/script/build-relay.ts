#!/usr/bin/env bun

import { createHash } from "node:crypto"
import { cp, mkdir, writeFile } from "node:fs/promises"
import path from "node:path"
import { buildRelayBundle } from "./app-assets"

// Builds the relay phone web bundle and writes, under --outdir, the bundle archive, its version
// manifest, and the plain static copy the relay's nginx serves as the offline fallback.
const version = process.env.OPENCODE_VERSION
if (!version) throw new Error("OPENCODE_VERSION is required")

const outdir = path.resolve(process.argv.find((arg) => arg.startsWith("--outdir="))?.slice("--outdir=".length) ?? ".")
await mkdir(outdir, { recursive: true })

const { archive, dist } = await buildRelayBundle(version)
const bundle = `web-${version}.bin`
const sha256 = createHash("sha256").update(archive).digest("hex")

await writeFile(path.join(outdir, bundle), archive)
await writeFile(path.join(outdir, "web.json"), `${JSON.stringify({ version, bundle, sha256 }, null, 2)}\n`)
await cp(dist, path.join(outdir, "web-static"), {
  recursive: true,
  filter: (source) => !source.endsWith(".map"),
})

console.log(
  JSON.stringify({
    bundle: path.join(outdir, bundle),
    manifest: path.join(outdir, "web.json"),
    static: path.join(outdir, "web-static"),
  }),
)
