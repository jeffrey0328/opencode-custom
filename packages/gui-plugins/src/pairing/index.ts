import { Plugin, Store } from "@opencode/plugin/gui"
import { builtinCatalog } from "@opencode/plugin/gui/builtin"
import en from "./i18n/en"
import pair from "./icons/pair.svg?raw"
import { VisitorNames } from "./visitor-names"

export default Plugin.define({
  icons: { pair },
  stores: {
    visitorNames: Store.global(VisitorNames, { names: {} }),
    computerNames: Store.global(VisitorNames, { names: {} }),
  },
  i18n: builtinCatalog({ en, zh: () => import("./i18n/zh") }),
})
