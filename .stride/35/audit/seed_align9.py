"""Add a fresh two-pending-card session to the align9 trial and focus the window on it (delivery state)."""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import preview

ROOT = Path(__file__).resolve().parent.parent / "preview-align9"
state = json.loads((ROOT / "trial.json").read_text(encoding="utf-8"))
home = Path(state["home"])
registration = json.loads((home / "state" / "opencode" / "service.json").read_text(encoding="utf-8"))
saved = preview.create_requests(registration, home, "黑豆试用 · 问题与权限")
preview.open_session(state, saved)
print(json.dumps(saved, ensure_ascii=False))
