import re

t = open(".stride/28/desktop.html", encoding="utf-8").read()
for m in re.finditer(r"modelPicker", t):
    start = max(0, m.start() - 300)
    chunk = t[start:start + 3500]
    if "providerRow" in chunk or "modelSearch" in chunk:
        print(chunk)
        print("=====")
        break
for m in re.finditer(r"<style[^>]*>(.*?)</style>", t, re.S):
    css = m.group(1)
    for rule in re.finditer(r"([^{}]+)\{([^{}]*)\}", css):
        sel = rule.group(1).strip()
        if re.search(r"pickerTitle|pickerSearch|pickerFoot|pickerHint|\.modal\b|\.modalHead|\.modalFoot", sel):
            print("CSS", sel, "=>", rule.group(2).strip()[:400])
