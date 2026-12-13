import desktop from "../../packages/desktop/electron.vite.config"
import path from "node:path"

export default async (env: Parameters<typeof desktop>[0]) => {
  const config = await desktop(env)
  const root = process.env.OPENCODE_DESKTOP_TEST_ROOT
  if (!root) throw new Error("OPENCODE_DESKTOP_TEST_ROOT is required")
  for (const name of ["main", "preload", "renderer"] as const) {
    config[name].cacheDir = path.join(root, "vite-cache", name)
  }
  return config
}
