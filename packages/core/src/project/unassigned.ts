export * as ProjectUnassigned from "./unassigned.js"

import os from "os"
import path from "path"
import { Effect, Option, Schema } from "effect"
import { ChildProcess } from "effect/process"
import { parse } from "jsonc-parser"
import { ConfigExperimental } from "@opencode/schema/config/experimental"
import { FSUtil } from "@opencode/util/fs-util"
import { AppProcess } from "@opencode/util/process"
import { names } from "../config/names.js"
import { AbsolutePath } from "../schema.js"

// Conversations with no project each run in their own folder, `<root>/<YYYY-MM-DD>/<HH-mm-ss>`.

/** The default root's name inside the system Documents folder. */
export const FOLDER = "No Project"

const DATE = /^\d{4}-\d{2}-\d{2}$/

const decode = Schema.decodeUnknownOption(
  Schema.Struct({ experimental: Schema.Struct({ no_project: ConfigExperimental.NoProject }) }),
)

/** The user's choice of root in the global config, and the roots chosen before it. */
export const settings = Effect.fnUntraced(function* (fs: FSUtil.Interface, config: string) {
  const texts = yield* Effect.forEach(names, (name) =>
    fs.readFileStringSafe(path.join(config, name)).pipe(Effect.orElseSucceed(() => undefined)),
  )
  const found = texts.reduce<ConfigExperimental.NoProject>(
    (previous, text) =>
      Option.match(decode(text === undefined ? undefined : parse(text, [], { allowTrailingComma: true })), {
        onNone: () => previous,
        onSome: (document) => document.experimental.no_project,
      }),
    {},
  )
  return {
    directory: found.directory && path.isAbsolute(found.directory) ? path.normalize(found.directory) : undefined,
    previous: (found.previous ?? []).filter((item) => path.isAbsolute(item)).map((item) => path.normalize(item)),
  }
})

/**
 * The system's Documents folder. Windows may redirect it, as OneDrive does, and Linux names it in its XDG user dirs.
 * Both describe the signed-in user's home, so any other home has a plain Documents.
 */
export const documents = Effect.fnUntraced(function* (
  fs: FSUtil.Interface,
  proc: AppProcess.Interface,
  home: string,
) {
  const fallback = path.join(home, "Documents")
  if (home !== os.homedir()) return fallback
  if (process.platform === "linux") {
    const config = process.env.XDG_CONFIG_HOME || path.join(home, ".config")
    const text = yield* fs
      .readFileStringSafe(path.join(config, "user-dirs.dirs"))
      .pipe(Effect.orElseSucceed(() => undefined))
    return xdgDocuments(text ?? "", home) ?? fallback
  }
  if (process.platform !== "win32") return fallback
  // PowerShell reads the value as UTF-8; reg.exe would garble a folder such as `OneDrive\文档`.
  const result = yield* proc
    .run(
      ChildProcess.make(
        path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
        [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8;" +
            "(Get-Item -LiteralPath 'Registry::HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders')" +
            ".GetValue('Personal','','DoNotExpandEnvironmentNames')",
        ],
        { stdin: "ignore" },
      ),
      { timeout: "10 seconds" },
    )
    .pipe(Effect.orElseSucceed(() => undefined))
  const value = result?.exitCode === 0 ? result.stdout.toString("utf8").trim() : ""
  return value ? expandKnownFolder(value, { ...process.env, USERPROFILE: home }) : fallback
})

/** Expands the `%NAME%` references of a Windows known folder value. */
export function expandKnownFolder(value: string, env: Record<string, string | undefined>) {
  const variables = new Map(Object.entries(env).map(([name, item]) => [name.toUpperCase(), item]))
  return value.replace(/%([^%]+)%/g, (match, name: string) => variables.get(name.toUpperCase()) ?? match)
}

/** The Documents folder an XDG `user-dirs.dirs` file names, unless it names none. */
export function xdgDocuments(text: string, home: string) {
  const value = text.match(/^\s*XDG_DOCUMENTS_DIR\s*=\s*"((?:\\.|[^"\\])*)"/m)?.[1]?.replace(/\\(.)/g, "$1")
  if (!value) return
  const directory = value.replace(/^\$(\{HOME\}|HOME)/, home)
  if (!path.posix.isAbsolute(directory)) return
  // xdg-user-dirs disables a folder by pointing it at the home directory.
  if (path.posix.resolve(directory) === path.posix.resolve(home)) return
  return path.posix.resolve(directory)
}

/**
 * Whether `directory` is `root` or inside one of its dated folders. A root the user chose may also hold projects, so
 * its other subfolders are left alone.
 */
export function holds(root: string, directory: string) {
  if (!FSUtil.contains(root, directory)) return false
  const first = path.relative(root, directory).split(path.sep)[0]
  return first === "" || DATE.test(first)
}

/** Creates a folder for one conversation under `root`, named for the local date and time. */
export const createFolder = Effect.fnUntraced(function* (fs: FSUtil.Interface, root: string, now: Date) {
  const pad = (value: number) => String(value).padStart(2, "0")
  const day = path.join(root, `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`)
  const time = `${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`
  yield* fs.ensureDir(day)
  // Creating without `recursive` fails on a taken name, so two conversations never share a folder.
  const create = (attempt: number): Effect.Effect<AbsolutePath, FSUtil.Error> => {
    const directory = AbsolutePath.make(path.join(day, attempt === 1 ? time : `${time}-${attempt}`))
    return fs.makeDirectory(directory).pipe(
      Effect.as(directory),
      Effect.catchIf(
        (error) => error.reason._tag === "AlreadyExists",
        () => create(attempt + 1),
      ),
    )
  }
  return yield* create(1)
})
