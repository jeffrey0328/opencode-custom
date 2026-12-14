"""Main-conversation judgment table: prototype baseline vs product measured."""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
proto = json.loads((HERE / "proto-styles.json").read_text(encoding="utf-8"))
prod = json.loads((HERE / "me-main" / "prod-styles.json").read_text(encoding="utf-8"))

COLOR = {"color", "background-color", "border-color"}
SKIP = {"font-family", "display", "align-items", "justify-content", "flex-direction", "opacity"}
RECT_SKIP_HEIGHT = {"welcome", "recent", "compose", "chat", "side", "overlay", "settingsDialog", "modal"}


def num(v):
    try:
        return float(str(v).replace("px", "").replace("%", ""))
    except ValueError:
        return None


def close(a, b, tol):
    na, nb = num(a), num(b)
    if na is None or nb is None:
        return a == b
    return abs(na - nb) <= tol


rows = []
for state, keys in proto.items():
    pstate = prod.get(state, {})
    for key, pv in keys.items():
        dv = pstate.get(key)
        if not pv or not dv:
            continue
        for prop, want in pv.items():
            if prop in SKIP or prop == "rect":
                continue
            got = dv.get(prop)
            if got is None:
                continue
            tol = 0.51 if prop not in COLOR else 0
            if prop in COLOR:
                same = want.replace(" ", "") == got.replace(" ", "")
            else:
                same = close(want, got, tol)
            if not same:
                rows.append((state, key, prop, want, got))
        pr, dr = pv.get("rect"), dv.get("rect")
        if pr and dr:
            for i, axis in enumerate(("x", "y", "w", "h")):
                if i == 3 and key in RECT_SKIP_HEIGHT:
                    continue
                if abs(pr[i] - dr[i]) > 1:
                    rows.append((state, key, "rect." + axis, pr[i], dr[i]))

out = ["# 主对话判断表（原型基准 vs 实包测量）", ""]
cur = None
for state, key, prop, want, got in rows:
    if state != cur:
        out.append(f"\n## {state}\n")
        cur = state
    out.append(f"- {key}.{prop}: 原型 {want} → 实包 {got}")
(HERE / "style-judgment.md").write_text("\n".join(out) + "\n", encoding="utf-8")
print(len(rows), "deltas")
for state in proto:
    n = sum(1 for r in rows if r[0] == state)
    print(state, n)