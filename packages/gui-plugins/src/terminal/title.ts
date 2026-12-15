const template = "Terminal {{number}}"

// Default titles, including those of releases that created them in the interface language.
const numbered = [
  template,
  "محطة طرفية {{number}}",
  "Терминал {{number}}",
  "ターミナル {{number}}",
  "터미널 {{number}}",
  "เทอร์มินัล {{number}}",
  "终端 {{number}}",
  "終端機 {{number}}",
].map((text) => text.split("{{number}}"))

export function defaultTitle(number: number) {
  return template.replace("{{number}}", String(number))
}

/** The number of a default title such as "Terminal 2". */
export function titleNumber(title: string) {
  return numbered.flatMap(([before, after]) => {
    if (!title.startsWith(before) || !title.endsWith(after)) return []

    const digits = title.slice(before.length, title.length - after.length)

    return /^[1-9]\d*$/.test(digits) ? [Number(digits)] : []
  })[0]
}

const shellNames =
  /^(?:sh|bash|zsh|fish|dash|ksh|csh|tcsh|cmd|cmd\.exe|powershell|powershell\.exe|pwsh|pwsh\.exe|conhost\.exe|windowspowershell|命令提示符|命令提示字元)$/i

// Titles the shell sets by itself (a path, an elevated Windows console, a login prompt) rather than a name.
function shellTitle(title: string) {
  const text = title.trim()

  if (!text) return false

  if (/^(?:管理员|administrator|选择|select)\s*[:：]/i.test(text)) return true

  if (/^[A-Za-z]:[\\/]/.test(text) || /\.exe$/i.test(text)) return true

  if (/^(?:~|\/)\S*$/.test(text)) return true

  if (/^[\w.-]+@[\w.-]+(?::|\s)/.test(text)) return true

  return shellNames.test(text)
}

/**
 * A terminal's label: its user-given name, a default title in the interface language, or the localized terminal label
 * for a shell's own title instead of showing the shell's raw title.
 */
export const terminalTabLabel = (input: {
  title?: string
  userTitle?: string | null
  /** This terminal's position in the session's list, used to number unnumbered system titles when several are open. */
  number?: number
  t: (key: string, vars?: Record<string, string | number | boolean>) => string
}) => {
  const userTitle = input.userTitle?.trim()

  if (userTitle) return userTitle
  const title = input.title ?? ""
  const number = titleNumber(title)

  if (number !== undefined) return input.t("title.numbered", { number })

  if (title && !shellTitle(title)) return title

  return input.number !== undefined && input.number > 1
    ? input.t("title.numbered", { number: input.number })
    : input.t("tab.title")
}
