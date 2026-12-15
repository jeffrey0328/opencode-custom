import path from "path"
import fs from "fs"
import os from "os"
import { Context, Effect, Layer } from "effect"
// XDG on runtimes with a home directory; one tmp-rooted directory on workerd.
// The variants resolve through the `workerd` bundle condition, like the
// native-module stubs, so no runtime sniffing happens here.
import { roots } from "#global-roots"
import { Flock } from "./flock.js"
import { makeGlobalNode } from "./effect/app-node.js"

const app = "opencode"
const { data, cache, config, state, tmp } = roots(app)

const paths = {
  get home() {
    return process.env.OPENCODE_TEST_HOME ?? os.homedir()
  },
  data,
  bin: path.join(cache, "bin"),
  log: path.join(data, "log"),
  repos: path.join(data, "repos"),
  cache,
  config,
  state,
  tmp,
}

export const Path = paths

Flock.setGlobal({ state })

export class Service extends Context.Service<Service, Interface>()("@opencode/Global") {}

export interface Interface {
  readonly home: string
  readonly data: string
  readonly cache: string
  readonly config: string
  readonly state: string
  readonly tmp: string
  readonly bin: string
  readonly log: string
  readonly repos: string
}

export function make(input: Partial<Interface> = {}): Interface {
  // The acquired service canonicalizes default tmp; use it instead of Path.tmp for path comparisons.
  return {
    home: Path.home,
    data: Path.data,
    cache: Path.cache,
    config: Path.config,
    state: Path.state,
    tmp: input.tmp ?? Path.tmp,
    bin: Path.bin,
    log: Path.log,
    repos: Path.repos,
    ...input,
  }
}

// Only the first launch in a default home imports the previous directories. Publish each
// entire copy at once so a parallel CLI/server start cannot load half a plugin tree or database.
async function importDir(source: string, target: string, lock: string, service: Interface) {
  if (fs.existsSync(target)) return
  if (!fs.statSync(source, { throwIfNoEntry: false })?.isDirectory()) return

  await Flock.withLock(
    lock,
    async () => {
      if (fs.existsSync(target)) return
      await fs.promises.mkdir(path.dirname(target), { recursive: true })
      const stage = await fs.promises.mkdtemp(target + "-import-")
      try {
        await fs.promises.cp(source, stage, {
          recursive: true,
          filter: (file) => {
            if (path.basename(file) === ".git") return false
            const stat = fs.lstatSync(file)
            return stat.isDirectory() || stat.isFile()
          },
        })
        await fs.promises.rename(stage, target)
      } finally {
        await fs.promises.rm(stage, { recursive: true, force: true })
      }
    },
    // Keep the lock outside the directories being imported so creating it cannot mark a target as present.
    { dir: path.join(service.home, ".blackbean-locks") },
  )
}

async function prepareRoots(service: Interface) {
  const bean = path.join(service.home, ".blackbean")
  if (service.config === bean)
    await importDir(path.join(service.home, ".config", app), bean, "blackbean-config", service)
  if (service.data === path.join(bean, "data"))
    await importDir(path.join(service.home, ".local", "share", app), service.data, "blackbean-data", service)
  if (service.state === path.join(bean, "state"))
    await importDir(path.join(service.home, ".local", "state", app), service.state, "blackbean-state", service)
}

const acquire = (input: Partial<Interface>) =>
  Effect.gen(function* () {
    const service = Service.of(make(input))
    yield* Effect.promise(() => prepareRoots(service))
    yield* Effect.promise(() =>
      Promise.all(
        [service.data, service.config, service.state, service.log, service.bin, service.repos, service.tmp].map(
          (directory) => fs.promises.mkdir(directory, { recursive: true }),
        ),
      ),
    )
    const canonicalTmp = yield* Effect.promise(() => fs.promises.realpath(service.tmp))
    return Service.of({ ...service, tmp: input.tmp ?? canonicalTmp })
  })

const layer = Layer.effect(
  Service,
  Effect.suspend(() => acquire({ config: process.env.OPENCODE_CONFIG_DIR ?? Path.config })),
)

export const node = makeGlobalNode({ service: Service, layer: layer, deps: [] })

export const layerWith = (input: Partial<Interface>) => Layer.effect(Service, acquire(input))

export * as Global from "./global.js"
