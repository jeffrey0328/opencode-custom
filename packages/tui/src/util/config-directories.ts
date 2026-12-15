import path from "node:path"
import os from "node:os"
import { stat } from "node:fs/promises"

// Project config lives in `.blackbean`; `.opencode` stays readable for compatibility. Skills-only `.agent`
// directories are never terminal or MCP config. Within one directory `.blackbean` is listed last so it wins.
const projectNames = [".opencode", ".blackbean"] as const

export function configDirectories(config: string, cwd: string) {
  return unique([config, ...ancestors(cwd).flatMap(projectConfigNames)])
}

export function projectConfigDirectories(project: string, cwd: string, config?: string) {
  const directories = ancestors(cwd)
  const scoped = directories
    .slice(directories.indexOf(path.resolve(project)))
    .flatMap(projectConfigNames)
  if (!config) return unique(scoped)
  // The global config directory is not one of the project's own directories, even when it sits on the walk.
  const global = key(config)
  return unique(scoped.filter((directory) => key(directory) !== global))
}

export async function localProjectDirectory(cwd: string) {
  const directories = ancestors(cwd)
  const repositories = await Promise.all(
    directories.map((directory) =>
      Promise.all(
        [".git", ".hg"].map((name) =>
          stat(path.join(directory, name)).then(
            () => true,
            (error) => (isMissingPath(error) ? false : Promise.reject(error)),
          ),
        ),
      ).then((matches) => matches.some(Boolean)),
    ),
  )
  return directories.findLast((_, index) => repositories[index]) ?? path.resolve(cwd)
}

export function isMissingPath(error: unknown) {
  if (!error || typeof error !== "object") return false
  const code = "code" in error ? error.code : undefined
  return code === "ENOENT" || code === "ENOTDIR"
}

function projectConfigNames(directory: string) {
  return projectNames
    .filter((name) => name !== ".blackbean" || key(directory) !== key(os.homedir()))
    .map((name) => path.join(directory, name))
}

function key(value: string) {
  const resolved = path.resolve(value)
  return process.platform === "win32" ? resolved.toLowerCase() : resolved
}

function unique(directories: string[]) {
  const seen = new Set<string>()
  return directories.filter((directory) => {
    const item = key(directory)
    if (seen.has(item)) return false
    seen.add(item)
    return true
  })
}

function ancestors(cwd: string) {
  const directories: string[] = []
  for (let current = path.resolve(cwd); ; current = path.dirname(current)) {
    directories.push(current)
    if (path.dirname(current) === current) break
  }
  return directories.reverse()
}
