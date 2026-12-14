import re

t = open(".stride/28/desktop.html", encoding="utf-8").read()
for m in re.finditer(r"<style[^>]*>(.*?)</style>", t, re.S):
    css = m.group(1)
    for rule in re.finditer(r"([^{}]+)\{([^{}]*)\}", css):
        sel = rule.group(1).strip()
        body = rule.group(2).strip()
        if re.search(r"\.side\s|\.side$|\.side\.", sel) or re.search(r"doc|preview|body\b", sel):
            print(sel, "=>", body[:300])
            print("--")
