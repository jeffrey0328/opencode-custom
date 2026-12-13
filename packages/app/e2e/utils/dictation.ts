import { expect, type Page } from "@playwright/test"
import { SERVER, sessionHref } from "./app"
import { installSseTransport } from "./sse-transport"
import { expectSessionTitle } from "./waits"
import { mockWorkspace } from "./workspace"

declare global {
  interface Window {
    dictationTracks: MediaStreamTrack[]
  }
}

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

export const dictationDirectory = "C:/OpenCode/Dictation"

const sessionID = "ses_desktop_dictation"

const title = "Dictation session"

export async function setupDesktopDictation(page: Page, mode: "success" | "failure" | "pending", running = false) {
  await page.addInitScript(() => {
    const audio = new AudioContext()
    const oscillator = audio.createOscillator()
    const destination = audio.createMediaStreamDestination()
    oscillator.connect(destination)
    oscillator.start()
    const tracks: MediaStreamTrack[] = []
    Object.assign(window, { dictationTracks: tracks })
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      value: async () => {
        await audio.resume()
        const stream = destination.stream.clone()
        tracks.push(...stream.getAudioTracks())

        return stream
      },
    })
  })
  const prompts: unknown[] = []
  const transport = await installSseTransport(page, { server: SERVER, retry: 20 })
  await mockWorkspace(page, {
    name: "Dictation",
    directory: dictationDirectory,
    sessions: [{ id: sessionID, title }],
    sessionStatus: running ? { [sessionID]: { type: "running" } } : {},
    onPrompt: (prompt) => prompts.push(prompt.body),
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({
    server: SERVER,
    path: sessionHref(sessionID, "sidecar"),
    dictation: mode,
  })}`)
  await transport.waitForConnection()
  await expectSessionTitle(page, title)
  const editor = page.locator('[data-component="composer-editor"]')
  await expect(editor).toBeEditable()
  const voice = page.getByRole("region", { name: "Voice input" })

  const tracks = () => page.evaluate(() => window.dictationTracks.map((track) => track.readyState))

  return { editor, voice, tracks, prompts, transport }
}
