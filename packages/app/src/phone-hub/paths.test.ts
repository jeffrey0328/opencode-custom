import { expect, test } from "bun:test"
import { deviceName, pairCode, relayBase } from "./paths"

test("the renamed phone page retains its paired computer addresses and accepts both generations of QR links", () => {
  const page = new URL("https://example.org/blackbean/")
  const device = new URL(`${relayBase(page.pathname)}hub/d/desktop`, page)
  expect(device.href).toBe("https://example.org/opencode/hub/d/desktop")
  expect(pairCode("https://example.org/opencode/#pair=old", page)).toBe("old")
  expect(pairCode("https://example.org/blackbean/#pair=new", page)).toBe("new")
  expect(pairCode("https://other.example.org/blackbean/#pair=other", page)).toBeUndefined()
  expect(pairCode("https://example.org/other/#pair=other", page)).toBeUndefined()
  expect(relayBase("/preview/")).toBe("/preview/")
})

test("the pairing request names the phone from its user agent", () => {
  expect(deviceName("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15")).toBe("iPhone")
  expect(deviceName("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15")).toBe("iPad")
  expect(deviceName("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36")).toBe("Android")
  expect(deviceName("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36")).toBe("Phone")
})
