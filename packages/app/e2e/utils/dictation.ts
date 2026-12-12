import type { Page } from "@playwright/test"

type PartialResult = { resultIndex: number; results: { 0: { transcript: string }; length: number; isFinal: false }[] }

export async function mockDictation(page: Page, text: string) {
  await page.addInitScript((transcript) => {
    class Recognition {
      onresult?: (event: PartialResult) => void
      onerror?: (event: { error: string }) => void
      onend?: () => void
      disconnect = () => this.onerror?.({ error: "network" })

      start() {
        window.addEventListener("speech-disconnect", this.disconnect)
        this.onresult?.({ resultIndex: 0, results: [{ 0: { transcript }, length: 1, isFinal: false }] })
      }

      stop() {
        this.onend?.()
      }

      abort() {
        window.removeEventListener("speech-disconnect", this.disconnect)
      }
    }

    Object.defineProperty(window, "SpeechRecognition", { value: Recognition })
  }, text)

  return () => page.evaluate(() => window.dispatchEvent(new Event("speech-disconnect")))
}
