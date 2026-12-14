import re
from pathlib import Path

t = (Path(__file__).parent / "style-diff.md").read_text(encoding="utf-8")
for part in re.split(r"\n## ", t)[1:]:
    name = part.split("\n", 1)[0]
    n = sum(1 for line in part.splitlines() if line.startswith("| `"))
    print(f"{name:12s} {n}")
