// Pure helpers for replacing the relay's nginx static copy from a publish run. The publish script runs them and
// sends the generated commands over ssh; the swap itself runs as root with `sudo -n`.

/** One argument for a POSIX shell, quoted so no character is interpreted. */
export function shellQuote(value: string) {
  return `'${value.replaceAll("'", `'\\''`)}'`
}

/** The staging directory `mktemp -d "$HOME/oc-relay-web.XXXXXX"` printed; anything else stops the publish before it is removed. */
export function stagingPath(output: string) {
  const path = output.trim()

  if (!/^\/(?!.*\.\.)(home\/[\w.-]+|root)\/oc-relay-web\.[A-Za-z0-9]{6,}$/.test(path))
    throw new Error(`The relay returned an unexpected staging directory: ${JSON.stringify(path)}`)

  return path
}

/**
 * The root-side swap. The new copy is built beside the target first, so a failed copy leaves the served files alone.
 * The two renames then change what nginx serves; if the second fails, the previous copy is put back and the script
 * exits non-zero, which stops the publish.
 */
export function swapScript(input: { source: string; target: string }) {
  const next = shellQuote(`${input.target}.next`)
  const previous = shellQuote(`${input.target}.previous`)
  const target = shellQuote(input.target)

  return [
    "set -eu",
    `rm -rf ${next} ${previous}`,
    `cp -a ${shellQuote(input.source)} ${next}`,
    `chmod -R a+rX ${next}`,
    `if [ -e ${target} ]; then mv ${target} ${previous}; fi`,
    `if ! mv ${next} ${target}; then`,
    `  if [ -e ${previous} ]; then mv ${previous} ${target}; fi`,
    "  exit 1",
    "fi",
    `rm -rf ${previous}`,
  ].join("\n")
}

/** `sha256sum` lines (`<hash>  ./<path>`) from the relay, keyed by path relative to the static root. */
export function parseChecksums(listing: string) {
  return new Map(
    listing
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => {
        const match = /^([0-9a-f]{64}) {2}\.\/(.+)$/.exec(line)

        if (!match) throw new Error(`Unexpected checksum line from the relay: ${JSON.stringify(line)}`)

        return [match[2], match[1]] as const
      }),
  )
}

/** Paths the relay's copy does not hold exactly as uploaded: changed or missing, and extra files it keeps. */
export function treeProblems(local: ReadonlyMap<string, string>, remote: ReadonlyMap<string, string>) {
  const changed = [...local].flatMap(([path, hash]) => (remote.get(path) === hash ? [] : [path]))
  const extra = [...remote.keys()].flatMap((path) => (local.has(path) ? [] : [`${path} (extra)`]))

  return [...changed, ...extra]
}
