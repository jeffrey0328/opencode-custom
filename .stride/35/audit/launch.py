"""Start a separate copy of the built trial with a debugging port for the prototype audit.

Usage: python launch.py <port>
Uses its own drive-root home, never the user's trial window, the installed app or its service.
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import preview  # noqa: E402

HERE = Path(__file__).resolve().parent

if __name__ == "__main__":
    port = int(sys.argv[1])
    record = HERE / f"state-{port}.json"
    if record.exists():
        raise SystemExit("audit instance already recorded: " + record.read_text(encoding="utf-8"))
    original = preview.launch
    preview.launch = lambda home, *args: original(home, f"--remote-debugging-port={port}", *args)
    state, registration = preview.start_isolated(preview.checked_build(), record, "bean-audit-")
    home = Path(state["home"])
    saved = preview.create_requests(registration, home, "黑豆试用 · 问题与权限")
    preview.wait_window(state["desktop"])
    print(json.dumps({"home": str(home), "port": port, **saved}, ensure_ascii=False))
