"""Run real.py or proto.py with steps read from a UTF-8 file (avoids shell argument mangling of Chinese).

python C-run.py <real|proto> <steps.txt>
The first non-empty line of steps.txt is the output path (or -). Each following line is one step.
"""
import runpy
import sys
from pathlib import Path

here = Path(__file__).resolve().parent
tool, steps_file = sys.argv[1], sys.argv[2]
lines = [line.strip() for line in Path(steps_file).read_text(encoding="utf-8").splitlines()]
lines = [line for line in lines if line]
sys.argv = [f"{tool}.py", *lines]
sys.path.insert(0, str(here))
runpy.run_path(str(here / f"{tool}.py"), run_name="__main__")
