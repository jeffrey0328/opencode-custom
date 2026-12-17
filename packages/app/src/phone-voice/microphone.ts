export class MicrophoneError extends Error {
  constructor(error: DOMException) {
    super()
    this.name = error.name
  }

  reason() {
    if (this.name === "NotAllowedError") return "not-allowed"

    if (this.name === "NotFoundError") return "audio-capture"

    return "generic"
  }
}
