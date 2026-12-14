import json
import re

t = open(".stride/35/tree-probe.txt", encoding="utf-8", errors="replace").read()
start = t.find('{\n "chain"')
if start < 0:
    start = t.find('{\r\n "chain"')
snippet = t[start:]
# trim to matching end: last '}' in file
end = snippet.rfind("}")
data = json.loads(snippet[: end + 1])
for e in data["chain"]:
    print(
        e["slot"], e["comp"], e["rect"], "w=", e["w"], "pad=", e["padding"], "br=", e["borderRight"],
        "bg=", e["bg"], "of=", e["overflow"], "font=", e["font"],
    )
print("--- shadow hosts", len(data["shadow"]))
for s in data["shadow"]:
    h = s["host"]
    print(h["tag"], h["slot"], h["comp"], h["rect"], h["cls"], h["shadow"])
    for e in s["inner"][:10]:
        print("   ", e["tag"], e["slot"], e["rect"], e["font"], e["padding"], e["overflow"], e["w"])
