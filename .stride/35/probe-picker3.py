import re

t = open(".stride/28/desktop.html", encoding="utf-8").read()
for m in re.finditer(r"modelPicker", t):
    start = max(0, m.start() - 120)
    chunk = t[start:start + 2600]
    if "function" in chunk or "providerRow" in chunk or "modelKeys" in chunk:
        print(chunk)
        print("=====")
