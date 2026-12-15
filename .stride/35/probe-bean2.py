import re

t = open(".stride/28/desktop.html", encoding="utf-8").read()
i = t.find('id="bean"')
print(t[max(0, i - 300):i + 2200])
