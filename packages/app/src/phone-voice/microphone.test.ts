import { expect, test } from "bun:test"
import { MicrophoneError } from "./microphone"

test("distinguishes microphone denial and missing devices from other capture failures", () => {
  expect(new MicrophoneError(new DOMException("", "NotAllowedError")).reason()).toBe("not-allowed")
  expect(new MicrophoneError(new DOMException("", "NotFoundError")).reason()).toBe("audio-capture")
  expect(new MicrophoneError(new DOMException("", "NotReadableError")).reason()).toBe("generic")
  expect(new MicrophoneError(new DOMException("", "AbortError")).reason()).toBe("generic")
})
