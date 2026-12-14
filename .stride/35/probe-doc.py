import re

t = open(".stride/28/desktop.html", encoding="utf-8").read()
for m in re.finditer(r"<style[^>]*>(.*?)</style>", t, re.S):
    css = m.group(1)
    for rule in re.finditer(r"([^{}]+)\{([^{}]*)\}", css):
        sel = rule.group(1).strip()
        if re.search(r"\.doc\b|\.tree\b|\.files\b|\.paneHead|\.panehead", sel):
            print(sel, "=>", rule.group(2).strip()[:400])
            print("--")
