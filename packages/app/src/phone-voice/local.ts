import worklet from "./capture.js?url&no-inline"
import { MicrophoneError } from "./microphone"

// At 16 kHz, three minutes of signed 16-bit mono audio is at most 5.76 MB.
const MAX_BYTES = 16000 * 2 * 180

export function localDictation(
  transcribe: (pcm: Uint8Array) => Promise<string>,
  events: { ready: () => void; result: (text: string) => void; error: (reason: string) => void },
) {
  const abort = new AbortController()
  const context = new AudioContext()
  const chunks: Uint8Array[] = []
  let size = 0
  let stream: MediaStream | undefined
  let node: AudioWorkletNode | undefined

  const release = () => {
    stream?.getTracks().forEach((track) => track.stop())
    void context.close().catch(() => undefined)
  }

  async function start() {
    const input = await navigator.mediaDevices
      .getUserMedia({ audio: { channelCount: 1 }, video: false })
      .catch((error) => Promise.reject(error instanceof DOMException ? new MicrophoneError(error) : error))

    if (abort.signal.aborted) return input.getTracks().forEach((track) => track.stop())
    stream = input
    await Promise.all([context.resume(), context.audioWorklet.addModule(worklet)])

    if (abort.signal.aborted) return
    node = new AudioWorkletNode(context, "phone-microphone", { channelCount: 1 })
    node.onprocessorerror = () => events.error("generic")
    const track = input.getAudioTracks()[0]

    if (!track) return events.error("generic")
    track.onended = () => events.error("generic")
    node.port.onmessage = (event: MessageEvent<Int16Array>) => {
      if (abort.signal.aborted || !(event.data instanceof Int16Array)) return
      const bytes = new Uint8Array(event.data.buffer, event.data.byteOffset, event.data.byteLength)
      const remaining = MAX_BYTES - size

      if (remaining <= 0) return
      const part = bytes.slice(0, remaining)
      chunks.push(part)
      size += part.length
    }

    context.createMediaStreamSource(input).connect(node)
    node.connect(context.destination)
    events.ready()
  }

  void start().catch((error) => {
    if (!abort.signal.aborted) events.error(error instanceof MicrophoneError ? error.reason() : "generic")
  })

  return {
    stop() {
      if (!node || abort.signal.aborted) return
      const port = node.port
      const receive = port.onmessage
      stream?.getTracks().forEach((track) => {
        track.onended = null
        track.stop()
      })
      port.onmessage = (event) => {
        if (event.data !== "flushed") return receive?.call(port, event)
        release()

        if (abort.signal.aborted) return
        const pcm = new Uint8Array(size)
        let offset = 0
        chunks.forEach((chunk) => {
          pcm.set(chunk, offset)
          offset += chunk.length
        })
        void Promise.resolve().then(() => transcribe(pcm)).then(
          (text) => {
            if (!abort.signal.aborted) events.result(text)
          },
          () => {
            if (!abort.signal.aborted) events.error("generic")
          },
        )
      }

      port.postMessage("flush")
    },
    abort() {
      abort.abort()
      release()
    },
  }
}
