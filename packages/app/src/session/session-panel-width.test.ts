import { expect, test } from "bun:test"
import { clampSessionPanelWidth, fitsSidePane, workspacePanelWidthMax } from "./session-panel-width"

test("an automatic side pane needs room in the row, excluding the sidebar", () => {
  expect(fitsSidePane(820 - 240)).toBe(false)
  expect(fitsSidePane(777)).toBe(false)
  expect(fitsSidePane(778)).toBe(true)
})

test.each([
  ["keeps widths already within the limit", 800, 1700, false, false, 800],
  ["reserves the unified review pane minimum", 1600, 1700, false, false, 1220],
  ["reserves a larger minimum for split diffs", 1600, 1700, true, false, 900],
  // Regression: the old cap was 45% of the window, forcing the review pane to at least 55%.
  ["lets the chat panel take everything beyond the review pane minimum", 3440, 3440, false, false, 2960],
  ["holds the chat panel minimum when there is no room for both", 1600, 700, true, false, 450],
  ["never drops below the chat panel minimum on small windows", 1600, 0, false, false, 450],
  ["skips clamping before the layout is measured", 1600, undefined, false, false, 1600],
  ["lets a dragged width leave the side pane its hard minimum, split diffs included", 1600, 1700, true, true, 1380],
  ["keeps a dragged width below the default minimum", 420, 900, true, true, 420],
  ["never drops a dragged width below the hard chat minimum", 1600, 0, false, true, 400],
  ["raises a width dragged below the hard chat minimum before it rose", 320, 1700, false, true, 400],
])("%s", (_name, width, available, split, resized, expected) => {
  expect(clampSessionPanelWidth({ width, available, split, resized })).toBe(expected)
})

test.each([
  ["leaves the chat its 420px minimum at the reference window", 1286, 980, 560],
  ["lets a 1920px window take 1194px", 1920, 1614, 1194],
  ["keeps the floor when the row cannot hold both panels", 1286, 700, 304],
  ["keeps the floor on a narrower window", 1000, 700, 304],
  ["estimates from the window before the row is measured", 1286, undefined, 574],
  ["reserves the sidebar, the gap and the chat minimum in that estimate", 1920, undefined, 1208],
])("%s", (_name, viewport, available, expected) => {
  expect(workspacePanelWidthMax({ viewport, available })).toBe(expected)
})
