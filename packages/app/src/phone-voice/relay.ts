import { Option, Schema } from "effect"
import { relayBase } from "@/phone-hub/paths"
import worklet from "./capture.js?url&no-inline"
import { MicrophoneError } from "./microphone"

const decode = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Struct({ text: Schema.String, final: Schema.Boolean })),
)

export function relayDictation(events: {
  ready: () => void
  level: (value: number) => void
  result: (text: string, final: boolean) => void
  error: (reason: string) => void
}) {
  const session = new AbortController()
  const mic = new AbortController()
  const context = new AudioContext()
  const endpoint = new URL(`${relayBase(import.meta.env.BASE_URL)}hub/voice`, location.href)
  endpoint.protocol = endpoint.protocol === "https:" ? "wss:" : "ws:"
  const socket = new WebSocket(endpoint)

  const fail = (reason: string) => {
    if (!session.signal.aborted) events.error(reason)
  }

  mic.signal.addEventListener("abort", () => void context.close())
  socket.onclose = () => fail("network")
  socket.onerror = () => fail("network")
  socket.onmessage = (event) => {
    if (session.signal.aborted) return
    const message = Option.getOrUndefined(decode(event.data))

    if (!message) return fail("network")
    events.result(message.text, message.final)
  }

  async function start() {
    const ready = new Promise<void>((resolve) => {
      socket.onopen = () => resolve()
      session.signal.addEventListener("abort", () => resolve(), { once: true })
    })

    const input = navigator.mediaDevices
      .getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      })
      .catch((error) => Promise.reject(error instanceof DOMException ? new MicrophoneError(error) : error))
      .then((stream) => {
        const release = () => stream.getTracks().forEach((track) => track.stop())

        // A permission prompt may be answered after cancellation or timeout.
        if (mic.signal.aborted) release()
        else mic.signal.addEventListener("abort", release, { once: true })

        return stream
      })

    const [stream] = await Promise.all([input, context.resume(), context.audioWorklet.addModule(worklet), ready])

    if (mic.signal.aborted) return
    const node = new AudioWorkletNode(context, "phone-microphone", { channelCount: 1 })
    node.onprocessorerror = () => fail("generic")
    const track = stream.getAudioTracks()[0]

    if (!track) return fail("generic")
    track.onended = () => fail("generic")
    node.port.onmessage = (event: MessageEvent<Int16Array<ArrayBuffer>>) => {
      if (mic.signal.aborted) return

      if (socket.readyState !== WebSocket.OPEN || socket.bufferedAmount > 256_000) return fail("network")
      socket.send(event.data.buffer)
      const energy = event.data.reduce((sum, sample) => sum + sample * sample, 0) / event.data.length
      events.level(Math.min(1, Math.sqrt(energy) / 3000))
    }

    context.createMediaStreamSource(stream).connect(node)
    node.connect(context.destination)
    events.ready()
  }

  void start().catch((error) => fail(error instanceof MicrophoneError ? error.reason() : "generic"))

  return {
    stop() {
      mic.abort()

      if (socket.readyState !== WebSocket.OPEN) return fail("network")
      socket.send("finish")
    },
    abort() {
      session.abort()
      mic.abort()
      socket.close()
    },
  }
}
