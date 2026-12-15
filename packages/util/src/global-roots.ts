import os from "os"
import path from "path"

const home = os.homedir()
const bean = home ? path.join(home, ".blackbean") : undefined
const config = process.env.XDG_CONFIG_HOME

/** Keep explicit XDG locations; otherwise everything lives under ~/.blackbean. */
export function roots(app: string) {
  const under = (env: string | undefined, sub: string) =>
    env ? path.join(env, app) : bean ? path.join(bean, sub) : undefined

  return {
    data: under(process.env.XDG_DATA_HOME, "data")!,
    cache: under(process.env.XDG_CACHE_HOME, "cache")!,
    config:
      config && path.relative(path.join(home, ".config"), config) !== ""
        ? path.join(config, app)
        : bean!,
    state: under(process.env.XDG_STATE_HOME, "state")!,
    tmp: path.join(os.tmpdir(), app),
  }
}
