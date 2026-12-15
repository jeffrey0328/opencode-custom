import path from "path"
import fs from "fs"
import os from "os"
import { Context, Effect, Layer, Option, Schema } from "effect"
// XDG on runtimes with a home directory; one tmp-rooted directory on workerd.
// The variants resolve through the `workerd` bundle condition, like the
// native-module stubs, so no runtime sniffing happens here.
import { roots } from "#global-roots"
import { bytesToBase64 } from "./base64.js"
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

// The registration and server info of a service from before this import; anything unreadable counts as
// not running.
const decodeRegistration = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({ url: Schema.String, pid: Schema.Int, password: Schema.optional(Schema.String) }),
  ),
)
const decodeServerInfo = Schema.decodeUnknownOption(Schema.Struct({ version: Schema.String, pid: Schema.Int }))

// Only the first launch in a default home imports the previous directories, and only once per root: the
// marker outlives the import so a later start never revives entries the user removed from the new tree.
async function importDir(
  source: string,
  target: string,
  lock: string,
  service: Interface,
  options: { exclude?: readonly string[]; defer?: () => Promise<boolean> } = {},
) {
  // The lock directory is outside every imported root, so neither it nor the marker can make a target
  // look already imported.
  const marker = path.join(service.home, ".blackbean-locks", lock + ".imported")
  if (fs.existsSync(marker)) return
  // A missing source writes nothing, so the old directory can still be imported if it appears later.
  if (!fs.lstatSync(source, { throwIfNoEntry: false })?.isDirectory()) return

  await Flock.withLock(
    lock,
    async () => {
      if (fs.existsSync(marker)) return
      if (await options.defer?.()) return
      const copy = (file: string) => {
        if (path.dirname(file) === source && options.exclude?.includes(path.basename(file))) return false
        const stat = fs.lstatSync(file)
        return stat.isDirectory() || stat.isFile()
      }
      await fs.promises.mkdir(path.dirname(target), { recursive: true })
      const existing = fs.lstatSync(target, { throwIfNoEntry: false })
      if (existing && !existing.isDirectory()) return
      if (existing) await mergeInto(source, target, copy)
      else await publishAll(source, target, copy)
      await fs.promises.writeFile(marker, source)
    },
    { dir: path.join(service.home, ".blackbean-locks") },
  )
}

// Publish the whole copy at once so a parallel CLI/server start cannot load half a plugin tree or database.
async function publishAll(source: string, target: string, copy: (file: string) => boolean) {
  const stage = await fs.promises.mkdtemp(target + "-import-")
  try {
    await fs.promises.cp(source, stage, { recursive: true, filter: copy })
    await fs.promises.rename(stage, target)
  } finally {
    await fs.promises.rm(stage, { recursive: true, force: true })
  }
}

// A target that already exists holds what the current build wrote before this import, such as the log
// file, so only entries it is missing are copied and every one of them is published atomically.
// Nothing that is already in the target is replaced.
async function mergeInto(source: string, target: string, copy: (file: string) => boolean) {
  // Never merge into a repository that already has its own history.
  if (fs.lstatSync(path.join(target, ".git"), { throwIfNoEntry: false })) return
  const database = (entry: string) => entry.match(/^(.+\.(?:db|sqlite|sqlite3))(?:-(?:wal|shm|journal))?$/i)?.[1]
  const occupied = new Set((await fs.promises.readdir(target)).map(database).filter((name) => name !== undefined))
  const missing = (await fs.promises.readdir(source)).filter((entry) => copy(path.join(source, entry)))
  for (const entry of missing) {
    const published = path.join(target, entry)
    const group = database(entry)
    if (group && occupied.has(group)) continue
    const existing = fs.lstatSync(published, { throwIfNoEntry: false })
    if (existing) {
      if (existing.isDirectory() && fs.lstatSync(path.join(source, entry)).isDirectory())
        await mergeInto(path.join(source, entry), published, copy)
      continue
    }
    const stage = await fs.promises.mkdtemp(path.join(target, ".import-"))
    try {
      await fs.promises.cp(path.join(source, entry), path.join(stage, entry), { recursive: true, filter: copy })
      await fs.promises.rename(path.join(stage, entry), published).catch((err) => {
        // Another start published this entry first; its copy stays.
        if (!fs.lstatSync(published, { throwIfNoEntry: false })) throw err
      })
    } finally {
      await fs.promises.rm(stage, { recursive: true, force: true })
    }
  }
}

// A service left running by the previous install keeps writing the old database, so the data import
// waits for a start after that service is gone instead of copying a file that changes underneath it.
// Nothing here stops that process.
async function localServiceRunning(registration: string) {
  const text = await fs.promises.readFile(registration, "utf8").catch(() => undefined)
  if (text === undefined) return false
  const info = decodeRegistration(text)
  if (Option.isNone(info)) return false
  const credential = bytesToBase64(new TextEncoder().encode(`opencode:${info.value.password ?? ""}`))
  const response = await fetch(new URL("/api/info", info.value.url), {
    headers: { authorization: `Basic ${credential}` },
    signal: AbortSignal.timeout(2_000),
  }).catch(() => undefined)
  if (response === undefined || !response.ok) return false
  const body = decodeServerInfo(await response.json().catch(() => undefined))
  return Option.isSome(body) && body.value.pid === info.value.pid
}

async function prepareRoots(service: Interface) {
  const bean = path.join(service.home, ".blackbean")
  const oldState = path.join(service.home, ".local", "state", app)
  if (service.config === bean)
    await importDir(path.join(service.home, ".config", app), bean, "blackbean-config", service)
  if (service.data === path.join(bean, "data"))
    await importDir(path.join(service.home, ".local", "share", app), service.data, "blackbean-data", service, {
      defer: () => localServiceRunning(path.join(oldState, "service.json")),
    })
  // Locks are live process state; importing them would look like ownership that no process holds.
  if (service.state === path.join(bean, "state"))
    await importDir(oldState, service.state, "blackbean-state", service, { exclude: ["locks"] })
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
