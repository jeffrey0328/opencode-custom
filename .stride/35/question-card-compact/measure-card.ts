import { chromium } from "@playwright/test"
import { writeFileSync } from "node:fs"

const out = process.argv[2]
const pages = [
  { name: "demo-classic-composer", url: "http://127.0.0.1:6006/?id=session-question-per-ignore--demo&globals=locale:zh" },
  { name: "windows-dock", url: "http://127.0.0.1:6006/?id=session-question-per-ignore--windows-dock&globals=locale:zh" },
]

const browser = await chromium.launch()
const result: Record<string, unknown> = {}

for (const entry of pages) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  await page.goto(entry.url, { waitUntil: "networkidle" })
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  await page.waitForTimeout(800)
  result[entry.name] = await page.evaluate(() => {
    const scope = '[data-component="session-question-dock"] '
    const metrics = (selector: string, fields: string[]) => {
      const el = document.querySelector(scope + selector) ?? document.querySelector(selector)
      if (!el) return null
      const style = getComputedStyle(el)
      const box = el.getBoundingClientRect()
      const values: Record<string, number | string | null> = { width: box.width, height: box.height }
      for (const field of fields) values[field] = style.getPropertyValue(field)
      return values
    }
    const scroll = (selector: string) => {
      const el = document.querySelector(selector)
      if (!el) return null
      return { clientHeight: el.clientHeight, scrollHeight: el.scrollHeight, scrolls: el.scrollHeight > el.clientHeight }
    }
    const card = document.querySelector('[data-component="dock-prompt"][data-kind="question"]')
    const cardBox = card?.getBoundingClientRect()
    return {
      card: metrics('[data-component="dock-prompt"][data-kind="question"]', [
        "padding",
        "max-block-size",
        "max-height",
        "font-size",
        "line-height",
        "width",
      ]),
      cardBox: cardBox ? { width: cardBox.width, height: cardBox.height } : null,
      body: metrics('[data-slot="question-body"]', ["padding", "gap"]),
      questionText: metrics('[data-slot="question-text"]', ["font-size", "line-height", "font-weight"]),
      options: metrics('[data-slot="question-options"]', ["gap", "padding", "margin"]),
      option: metrics('[data-slot="question-option"]', ["padding", "min-height", "min-block-size"]),
      optionLabel: metrics('[data-slot="option-label"]', ["font-size", "line-height"]),
      optionDescription: metrics('[data-slot="option-description"]', ["font-size", "line-height"]),
      hint: metrics('[data-slot="question-hint"]', ["font-size", "line-height"]),
      footer: metrics('[data-slot="question-footer"]', ["padding", "gap"]),
      footerButton: metrics('[data-slot="question-footer-actions"] button', ["font-size", "line-height", "height", "min-height"]),
      advanceButton: metrics('[data-slot="question-advance"]', ["font-size", "line-height", "height"]),
      ignoreButton: metrics('[data-slot="question-ignore"], [data-slot="windows-question-ignore"]', [
        "font-size",
        "line-height",
        "height",
        "min-height",
      ]),
      conversation: metrics('[data-component="session-turn"] [data-component="markdown"]', ["font-size", "line-height"]),
      cardScroll: scroll('[data-slot="windows-question-content"]') ?? scroll('[data-slot="question-options"]'),
      dockRoot: metrics('[data-component="session-question-dock"]', ["width", "max-width"]),
    }
  })
  await page.close()
}

await browser.close()
writeFileSync(out, JSON.stringify(result, null, 2))
console.log("wrote", out)