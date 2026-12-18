#!/usr/bin/env bun
// Prints a pull request body from .github/pull_request_template.md with every required section filled, the type box
// and both checklist boxes ticked. Usage:
//   bun script/pr-body.ts --type fix|feat|refactor|docs --what "..." --verify "..." [--issue "Closes #12"] [--screens "..."]
// `fix`, `chore` and `test` PRs need an issue (`Closes #n`); without --issue the section says N/A, which is right for
// feat, docs and refactor only.
import path from "path"
import { parseArgs } from "util"

const root = path.resolve(import.meta.dir, "..")
const kinds: Record<string, string> = {
  fix: "Bug fix",
  feat: "New feature",
  refactor: "Refactor / code improvement",
  docs: "Documentation",
}

const parsed = parseArgs({
  args: Bun.argv.slice(2),
  options: {
    type: { type: "string" },
    what: { type: "string" },
    verify: { type: "string" },
    issue: { type: "string" },
    screens: { type: "string" },
  },
})

const kind = kinds[parsed.values.type ?? ""]
if (!kind || !parsed.values.what || !parsed.values.verify) {
  console.error('Usage: bun script/pr-body.ts --type fix|feat|refactor|docs --what "..." --verify "..." [--issue "Closes #12"] [--screens "..."]')
  process.exit(1)
}

const template = (await Bun.file(path.join(root, ".github/pull_request_template.md")).text()).replaceAll("\r\n", "\n")
const sections = template.split(/^(?=### )/m)

const fill: Record<string, string> = {
  "### Issue for this PR": parsed.values.issue ?? "N/A",
  "### What does this PR do?": parsed.values.what,
  "### How did you verify your code works?": parsed.values.verify,
  "### Screenshots / recordings": parsed.values.screens ?? "N/A",
}

const body = sections
  .map((section) => {
    const heading = section.split("\n", 1)[0].trim()
    const replacement = fill[heading]
    if (replacement !== undefined) return `${heading}\n\n${replacement.trim()}\n\n`
    if (heading === "### Type of change") return section.replace(`- [ ] ${kind}`, `- [x] ${kind}`)
    if (heading === "### Checklist") return section.replaceAll("- [ ]", "- [x]")
    return section
  })
  .join("")

// The template's own headings are what review automation checks, so fail instead of printing a body that lost one.
for (const heading of template.match(/^### .+$/gm) ?? [])
  if (!body.includes(`${heading}\n`)) throw new Error(`The generated body lost ${heading}`)

process.stdout.write(body)
