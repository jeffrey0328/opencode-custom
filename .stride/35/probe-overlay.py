import re

t = open(".stride/28/desktop.html", encoding="utf-8").read()
print(len(t))
for m in re.finditer(r'class="[^"]*overlay', t):
    print(m.start(), t[m.start() - 150:m.start() + 900].replace("\n", " ")[:1050])
    print("---")
