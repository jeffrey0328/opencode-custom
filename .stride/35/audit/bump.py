import json
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[3]
version = sys.argv[1] if len(sys.argv) > 1 else "2.4.10"
files = [root / "package.json"]
for base in ("packages", "sdks", "services"):
    files.extend((root / base).rglob("package.json"))
files = [p for p in files if "node_modules" not in p.parts and "dist" not in p.parts]
changed = []
for path in files:
    data = json.loads(path.read_text(encoding="utf-8"))
    if not data.get("version"):
        continue
    data["version"] = version
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    changed.append(str(path.relative_to(root)))
print(json.dumps(changed, ensure_ascii=False, indent=1))
