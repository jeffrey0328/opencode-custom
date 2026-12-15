import re

t = open(".stride/28/desktop.html", encoding="utf-8").read()
i = t.find("function modelPicker")
print(t[i:i + 3000])
