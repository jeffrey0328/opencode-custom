import { createRequire } from "node:module"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import app from "../../packages/app/vite.js"

const fromApp = createRequire(new URL("../../packages/app/package.json", import.meta.url))
const { build, runnerImport } = await import(pathToFileURL(fromApp.resolve("vite")))
const { icons } = (await runnerImport(resolve("vite.icons.ts"))).module
await build({
  configFile: false,
  envFile: false,
  logLevel: "error",
  plugins: [app, icons("prod", "none")],
  resolve: { dedupe: ["solid-js"] },
  build: {
    outDir: process.argv[2],
    target: "esnext",
    cssCodeSplit: false,
    copyPublicDir: false,
    rolldownOptions: { input: resolve("e2e/utils/windows-menu.html") },
  },
})
