import desktop from "./native-vite.config"

export default async (env: Parameters<typeof desktop>[0]) => {
  const config = await desktop(env)
  config.renderer.server = { host: "127.0.0.1", port: 6470, strictPort: true }
  return config
}
