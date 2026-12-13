import { createRequire } from "node:module"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import app from "../../packages/app/vite.js"

const fromApp = createRequire(new URL("../../packages/app/package.json", import.meta.url))
const { build, runnerImport } = await import(pathToFileURL(fromApp.resolve("vite")))
const { icons } = (await runnerImport(resolve("vite.icons.ts"))).module

const desktop = process.env.VITE_OPENCODE_SERVER_MODE === "none"
await build({
  configFile: false,
  envFile: false,
  logLevel: "error",
  plugins: [app, icons("prod", process.env.VITE_OPENCODE_SERVER_MODE)],
  resolve: { dedupe: ["solid-js"] },
  base: desktop ? "/" : "/blackbean/",
  build: {
    outDir: process.argv[2],
    target: "esnext",
    cssCodeSplit: false,
    copyPublicDir: false,
    rolldownOptions: {
      input: {
        web: resolve("index.html"),
        ...(desktop ? { desktop: resolve(import.meta.dirname, "preview.tsx") } : {}),
      },
      output: { entryFileNames: "[name].js" },
    },
  },
})
