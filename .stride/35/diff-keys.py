import re
from collections import Counter
from pathlib import Path

t = (Path(__file__).parent / "style-diff.md").read_text(encoding="utf-8")
for part in re.split(r"\n## ", t)[1:]:
    name = part.split("\n", 1)[0]
    keys = Counter()
    for line in part.splitlines():
        m = re.match(r"\| `([^`]+)` \|", line)
        if m:
            keys[m.group(1)] += 1
    print(name, dict(keys))
