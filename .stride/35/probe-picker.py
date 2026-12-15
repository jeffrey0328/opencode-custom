import json
import re

d = json.load(open(".stride/35/proto-styles.json", encoding="utf-8"))
for key in ["modelPicker", "modelSearch", "providerRow", "addProvider", "side", "panehead", "paneheadButton", "sheet", "sheetActive", "sheetTabBar", "sideToolHead", "tree", "document", "splitterRight"]:
    value = d["picker"].get(key) if key in d["picker"] and d["picker"].get(key) else d["side-files"].get(key)
    print(key, "=>", json.dumps(value))

t = open(".stride/28/desktop.html", encoding="utf-8").read()
for m in re.finditer(r"<style[^>]*>(.*?)</style>", t, re.S):
    css = m.group(1)
    for rule in re.finditer(r"([^{}]+)\{([^{}]*)\}", css):
        sel = rule.group(1).strip()
        if re.search(r"modelPicker|modelSearch|providerRow|addProvider|picker", sel):
            print(sel, "=>", rule.group(2).strip()[:600])
            print("--")
# picker markup
for m in re.finditer(r"class=\"modelPicker", t):
    print("MARKUP", t[m.start() - 200:m.start() + 2200].replace("\n", " ")[:2400])
    break
