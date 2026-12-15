"""Run proto.py or real.py with steps read from a UTF-8 JSON file (avoids shell encoding loss).

python B-call.py proto|real <out|-> <steps.json>
"""
import json
import runpy
import sys
from pathlib import Path

tool, out, steps_file = sys.argv[1], sys.argv[2], sys.argv[3]
steps = json.loads(Path(steps_file).read_text(encoding="utf-8"))
sys.argv = [f"{tool}.py", out, *steps]
sys.path.insert(0, str(Path(__file__).resolve().parent))
runpy.run_path(str(Path(__file__).resolve().parent / f"{tool}.py"), run_name="__main__")
