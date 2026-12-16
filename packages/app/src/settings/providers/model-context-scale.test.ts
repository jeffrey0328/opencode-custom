import { expect, test } from "bun:test"
import { contextMax, contextPosition, contextValue } from "./model-context-scale"

test("context scale preserves exact common marks and snaps only near them", () => {
  expect(contextValue(300, true)).toBe("128000")
  expect(contextValue(410, true)).toBe("200000")
  expect(contextValue(390, true)).toBe("200000")
  expect(contextValue(389, true)).toBe("192080")
  expect(contextValue(600, true)).toBe("400000")
  expect(contextValue(900, true)).toBe("1048576")
  expect(contextValue(411, true)).toBe("206160")
  expect(contextValue(401)).toBe("200560")
})

test("context scale supports automatic, intermediate and out-of-range values", () => {
  expect(contextPosition("")).toBe(0)
  expect(contextValue(0)).toBe("")
  expect(contextPosition("144000")).toBe(322)
  expect(contextPosition("3000000")).toBe(contextMax)
  expect(contextPosition("unknown")).toBe(1)
  expect(contextValue(contextMax + 100)).toBe("2000000")
})
