import re

t = open(".stride/28/desktop.html", encoding="utf-8").read()
i = t.find("const bean")
if i < 0:
    i = t.find("bean=")
print(t[max(0, i - 200):i + 1800])
