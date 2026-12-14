import json
from pathlib import Path

d = json.loads((Path(__file__).parent.parent / "proto-styles.json").read_text(encoding="utf-8"))
for state, keys in d.items():
    present = [k for k, v in keys.items() if v]
    print(state, len(present), present)
