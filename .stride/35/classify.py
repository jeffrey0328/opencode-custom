import re
from collections import Counter

t = open(".stride/35/style-judgment.md", encoding="utf-8").read()
states = {}
order = []
for m in re.finditer(r"^## (.+)$", t, re.M):
    states[m.group(1)] = m.start()
    order.append(m.group(1))

result = {}
for index, name in enumerate(order):
    start = states[name]
    end = states[order[index + 1]] if index + 1 < len(order) else len(t)
    lines = [line for line in t[start:end].splitlines()[2:] if line.startswith("- ")]
    keys = Counter(line[2:].split(":")[0].split(".")[0] for line in lines)
    result[name] = (len(lines), keys)

for name in order:
    count, keys = result[name]
    print(f"== {name} {count}")
    print("   " + ", ".join(f"{key}:{value}" for key, value in keys.most_common()))
