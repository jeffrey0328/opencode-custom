// The audio graph runs at the device rate (usually 44.1 or 48 kHz). Average
// each interval into a 16 kHz sample and transfer 64 ms of PCM at a time.
class PhoneMicrophone extends AudioWorkletProcessor {
  samples = new Int16Array(1024)
  index = 0
  phase = 0
  sum = 0
  count = 0
  constructor() {
    super()
    this.port.onmessage = (event) => {
      if (event.data !== "flush") return
      if (this.index) this.port.postMessage(this.samples.slice(0, this.index))
      this.index = 0
      this.port.postMessage("flushed")
    }
  }

  process(inputs) {
    const channel = inputs[0]?.[0]
    if (!channel) return true

    for (const sample of channel) {
      this.sum += sample
      this.count++
      this.phase += 16000
      if (this.phase < sampleRate) continue

      this.phase -= sampleRate
      this.samples[this.index++] = Math.round(Math.min(1, Math.max(-1, this.sum / this.count)) * 32767)
      this.sum = 0
      this.count = 0
      if (this.index !== this.samples.length) continue

      this.port.postMessage(this.samples, [this.samples.buffer])
      this.samples = new Int16Array(1024)
      this.index = 0
    }
    return true
  }
}

registerProcessor("phone-microphone", PhoneMicrophone)
