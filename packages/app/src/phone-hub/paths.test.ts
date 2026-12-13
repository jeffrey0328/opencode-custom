import { expect, test } from "bun:test"
import { pairCode, relayBase } from "./paths"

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
