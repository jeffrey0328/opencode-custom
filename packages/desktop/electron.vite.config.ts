import { defineConfig } from "electron-vite"
import type { Plugin } from "vite"
import { pickerPlugin } from "./script/picker"
import { nodePtyPackage } from "./script/utils"

function resolveChannel() {
  const raw = process.env.OPENCODE_CHANNEL

  if (raw === "local" || raw === "dev" || raw === "beta" || raw === "prod") return raw

  if (raw === "latest") return "prod"

  return "dev"
}

const appPlugin = (await import("@opencode/app/vite")).default

// The renderer is split into the two chunks the first paint needs, in this order:
//
// - `splash`: what the HTML entry reaches through static imports (the entry chunk paints the startup overlay).
// - `app`: everything `boot.tsx` reaches. `boot` is a dynamic import, so this chunk loads after the splash paints.
//
// Automatic splitting otherwise fragments the initial graph into ~50 files shared with lazy routes, and each file
// costs the renderer a main-thread request round trip through the main process before first paint. One group whose
// `name` decides per module is not enough: rolldown keeps modules that the app graph also reaches (Solid, the brand
// splash) in the app chunk, which leaves the entry importing the whole app and the window blank until it evaluates.
// Two groups force them into `splash`. Rolldown hands every chunk-name call a fresh context, so the graphs are
// walked once per output.
const initialGraph = new Set<string>()

const splashGraph = new Set<string>()

// Module ids may carry a query or a hash; both graphs are matched on the file path alone.
const modulePath = (id: string) => id.replaceAll("\\", "/").split(/[?#]/, 1)[0]

const initialChunk: Plugin = {
  name: "opencode-desktop:initial-chunk",
  renderStart() {
    const modules = [...this.getModuleIds()]
    // The HTML entry module is not flagged as an entry when this runs, so it is matched by path like boot.tsx.
    // Its static graph is the splash only: `boot` is a dynamic import, so the first paint never waits for the app.
    splashGraph.clear()
    modules.filter((id) => modulePath(id).endsWith("/renderer/index.tsx")).forEach((id) => splashGraph.add(id))

    for (const id of splashGraph) this.getModuleInfo(id)?.importedIds.forEach((imported) => splashGraph.add(imported))
    initialGraph.clear()
    modules.filter((id) => modulePath(id).endsWith("/renderer/boot.tsx")).forEach((id) => initialGraph.add(id))

    // A Set's iterator also visits members added while iterating, so this reaches every static import.
    for (const id of initialGraph) this.getModuleInfo(id)?.importedIds.forEach((imported) => initialGraph.add(imported))
  },
}

export default defineConfig(({ command }) => {
  const channel = resolveChannel()
  const nodePtyPkg = nodePtyPackage()

  return {
    main: {
      resolve: {
        dedupe: ["effect"],
      },
      define: {
        // Local renderer/server mode still uses the dev application identity and updater policy.
        "import.meta.env.OPENCODE_CHANNEL": JSON.stringify(channel === "local" ? "dev" : channel),
      },
      build: {
        minify: command === "build",
        rolldownOptions: {
          input: { index: "src/main/index.ts" },
          output: {
            format: "es",
            // DesktopPaths resolves resources from the main output directory,
            // including when the lazy desktop entry shares it with other chunks.
            chunkFileNames: "[name]-[hash].js",
          },
        },
        externalizeDeps: {
          // Bundle the Effect family together.
          exclude: ["effect", "@effect/platform-node", "@effect/platform-node-shared", "drizzle-orm"],
          include: [nodePtyPkg],
        },
      },
      plugins: [
        {
          name: "opencode:node-pty-narrower",
          enforce: "pre",
          resolveId(s) {
            if (s === "@lydell/node-pty") return nodePtyPkg

            return undefined
          },
        },
        {
          // Rolldown emits its own scoped createRequire runtime for CommonJS dependencies.
          // electron-vite's post-bundle regex shim injects a top-level `const require` that collides
          // with bundled ESM modules declaring their own `require` (such as @effect/platform-node).
          name: "opencode:disable-esm-shim",
          configResolved(config) {
            const shim = config.plugins.find((plugin) => plugin.name === "vite:esm-shim")

            if (shim) delete shim.renderChunk
          },
        },
      ],
    },
    preload: {
      build: {
        minify: command === "build",
        rolldownOptions: {
          input: { index: "src/preload/index.ts" },
          output: {
            format: "cjs",
            // The package is "type": "module". Under --no-sandbox Electron loads the preload
            // through Node's module loader, which treats a .js file as ESM and fails on
            // require("electron"). The sandboxed path ignores the extension.
            entryFileNames: "[name].cjs",
          },
        },
      },
    },
    renderer: {
      experimental: {
        bundledDev: true,
      },
      define: {
        "import.meta.env.OPENCODE_VERSION": JSON.stringify(process.env.OPENCODE_VERSION),
        "import.meta.env.VITE_OPENCODE_CHANNEL": JSON.stringify(channel),
        "import.meta.env.OPENCODE_TEST_ONBOARDING": JSON.stringify(
          command === "serve" && process.env.OPENCODE_TEST_ONBOARDING === "1",
        ),
      },
      plugins: [pickerPlugin(), appPlugin, initialChunk],
      publicDir: "../../../app/public",
      root: "src/renderer",
      build: {
        minify: command === "build",
        sourcemap: true,
        rolldownOptions: {
          input: {
            main: "src/renderer/index.html",
          },
          output: {
            codeSplitting: {
              groups: [
                { name: "splash", test: (id) => splashGraph.has(id), priority: 20 },
                { name: "app", test: (id) => initialGraph.has(id), priority: 10 },
              ],
            },
          },
        },
      },
    },
  }
})
