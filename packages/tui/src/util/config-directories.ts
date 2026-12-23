import path from "node:path"
import os from "node:os"

// Project config lives in `.blackbean`; `.opencode` stays readable for compatibility. Skills-only `.agent`
// directories are never terminal or MCP config. Within one directory `.blackbean` is listed last so it wins.
const projectNames = [".opencode", ".blackbean"] as const

export function configDirectories(config: string, cwd: string) {
  return unique([config, ...ancestors(cwd).flatMap(projectConfigNames)])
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
