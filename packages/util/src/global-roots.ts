import os from "os"
import path from "path"

const home = os.homedir()
const data = process.env.XDG_DATA_HOME || (home ? path.join(home, ".local", "share") : undefined)
const cache = process.env.XDG_CACHE_HOME || (home ? path.join(home, ".cache") : undefined)
const config = process.env.XDG_CONFIG_HOME
const state = process.env.XDG_STATE_HOME || (home ? path.join(home, ".local", "state") : undefined)

/** Keep explicit XDG locations and the existing data, cache and state roots. */
export function roots(app: string) {
  return {
    data: path.join(data!, app),
    cache: path.join(cache!, app),
    config:
      config && path.relative(path.join(home, ".config"), config) !== ""
        ? path.join(config, app)
        : path.join(home, ".blackbean"),
    state: path.join(state!, app),
    tmp: path.join(os.tmpdir(), app),
  }
}
