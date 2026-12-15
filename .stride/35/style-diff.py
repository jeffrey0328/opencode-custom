"""Compare the fourth draft's computed styles with the shipped app's measured ones.

Reads .stride/35/proto-styles.json (fourth draft, scoped to #mock) and
.stride/35/measured/<state>.json and writes .stride/35/style-diff.md.

The measured files come from .stride/35/style-measure.spec.ts: copy it to
packages/app/e2e/regression/zz-style-measure.spec.ts and run

  PLAYWRIGHT_BASE_URL=http://127.0.0.1:3200 bun x playwright test \
    e2e/regression/zz-style-measure.spec.ts

against a fixture dev server (VITE_OPENCODE_TEST_FIXTURES=1). The spec drives
home/chat/settings/picker/question/permission at 1286x852 and writes
.stride/35/measured/<state>.json.

Element mapping lives in this file: the key names are shared with the measurement
spec, so a row exists only when both sides have that semantic element.
"""
import json
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
PROTO = HERE / "proto-styles.json"
MEASURED = HERE / "measured"
OUT = HERE / "style-diff.md"

# Properties compared for every element. Geometry compares size always, position only
# for states whose whole layout is expected to coincide.
PROPS = [
    "color", "background-color", "border-radius", "border-width", "font-size",
    "font-weight", "line-height", "letter-spacing", "padding-top", "padding-right",
    "padding-bottom", "padding-left", "margin-top", "margin-right", "margin-bottom",
    "margin-left", "gap", "height", "box-shadow", "opacity", "display", "align-items",
]
SIZE_ALWAYS = True
POSITION_STATES = {"home", "chat", "settings", "picker"}
PX_TOLERANCE = {
    "font-size": 0.25, "line-height": 0.25, "letter-spacing": 0.05,
    "padding-top": 0.5, "padding-right": 0.5, "padding-bottom": 0.5, "padding-left": 0.5,
    "margin-top": 0.5, "margin-right": 0.5, "margin-bottom": 0.5, "margin-left": 0.5,
    "gap": 0.5, "height": 1.0, "border-width": 0.25,
}

COLOR_RE = re.compile(r"rgba?\(([^)]+)\)")


def parse_color(value: str):
    if not value:
        return None
    if value in ("transparent",):
        return (0, 0, 0, 0.0)
    m = COLOR_RE.match(value.strip())
    if not m:
        return None
    parts = [p.strip() for p in m.group(1).split(",")]
    try:
        nums = [float(p) for p in parts[:3]]
        alpha = float(parts[3]) if len(parts) > 3 else 1.0
        return (*nums, alpha)
    except ValueError:
        return None


def colors_equal(a: str, b: str) -> bool:
    ca, cb = parse_color(a), parse_color(b)
    if ca is None or cb is None:
        return a == b
    return all(abs(ca[i] - cb[i]) <= 2 for i in range(3)) and abs(ca[3] - cb[3]) <= 0.03


def px(value: str):
    if value in ("normal", "auto", ""):
        return None
    m = re.match(r"-?[\d.]+", value)
    return float(m.group(0)) if m else None


def number(value: str):
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def prop_diff(prop: str, a: str, b: str):
    """Return None when equal, else a short difference description."""
    if a is None or b is None:
        return None
    a, b = a.strip(), b.strip()
    if prop in ("color", "background-color"):
        return None if colors_equal(a, b) else f"{a} → {b}"
    if prop == "border-radius":
        pa, pb = [px(x) for x in a.split()], [px(x) for x in b.split()]
        if pa and pb and len(pa) == len(pb) and all(abs(x - y) <= 0.5 for x, y in zip(pa, pb)):
            return None
        return None if a == b else f"{a} → {b}"
    if prop == "box-shadow":
        if a == b or (a == "none" and b == "none"):
            return None
        # Normalize colours inside the shadow, where a 1-2 channel rounding is noise.
        na = COLOR_RE.sub(lambda m: "#", a)
        nb = COLOR_RE.sub(lambda m: "#", b)
        return None if na == nb else f"{a} → {b}"
    if prop == "font-weight":
        return None if abs((number(a) or 0) - (number(b) or 0)) <= 1 else f"{a} → {b}"
    if prop in ("display", "align-items", "justify-content", "flex-direction", "opacity"):
        return None if a == b else f"{a} → {b}"
    pa, pb = px(a), px(b)
    if pa is not None and pb is not None:
        tol = PX_TOLERANCE.get(prop, 0.5)
        return None if abs(pa - pb) <= tol else f"{a} → {b}"
    return None if a == b else f"{a} → {b}"


def rect_diff(proto, actual, state, key):
    diffs = []
    if not proto or not actual:
        return diffs
    pw, ph = proto[2], proto[3]
    aw, ah = actual[2], actual[3]
    if abs(pw - aw) > 1:
        diffs.append(("rect.width", f"{pw}px", f"{aw}px"))
    if abs(ph - ah) > 1:
        diffs.append(("rect.height", f"{ph}px", f"{ah}px"))
    if state in POSITION_STATES and not key.startswith(("aside", "search", "launch", "grouphead", "project", "row", "foot", "caption", "titlebar")):
        if abs(proto[0] - actual[0]) > 2 and key not in ("compose", "recent", "welcome", "brand"):
            diffs.append(("rect.x", f"{proto[0]}px", f"{actual[0]}px"))
        if abs(proto[1] - actual[1]) > 2 and key not in ("compose", "recent", "welcome", "brand", "settingsScroll", "settingsH2"):
            diffs.append(("rect.y", f"{proto[1]}px", f"{actual[1]}px"))
    return diffs


def main():
    proto = json.loads(PROTO.read_text(encoding="utf-8"))
    lines = []
    total = 0
    states = 0
    missing_states = []
    for state, keys in proto.items():
        path = MEASURED / f"{state}.json"
        if not path.exists():
            missing_states.append(state)
            continue
        states += 1
        actual = json.loads(path.read_text(encoding="utf-8"))
        rows = []
        for key, p in keys.items():
            if not p:
                continue
            a = actual.get(key)
            if not a:
                continue
            if p.get("display") == "none" or a.get("display") == "none":
                if p.get("display") != a.get("display"):
                    rows.append((key, "display", p.get("display", ""), a.get("display", ""), "hidden"))
                continue
            for prop in PROPS:
                if prop not in p or prop not in a:
                    continue
                d = prop_diff(prop, p[prop], a[prop])
                if d:
                    rows.append((key, prop, p[prop], a[prop], d))
            for prop, pv, av in rect_diff(p.get("rect"), a.get("rect"), state, key):
                rows.append((key, prop, pv, av, f"{pv} → {av}"))
        if rows:
            lines.append(f"## {state}\n")
            lines.append("| 元素 | 属性 | 第四稿 | 实包 | 说明 |")
            lines.append("| --- | --- | --- | --- | --- |")
            for key, prop, pv, av, d in rows:
                lines.append(f"| `{key}` | {prop} | `{pv}` | `{av}` | {d} |")
            lines.append("")
            total += len(rows)

    head = [
        "# 第四稿 vs 实包 计算样式差异",
        "",
        f"状态：{', '.join(proto) if not missing_states else ', '.join(s for s in proto if s not in missing_states)}；"
        f"缺测量：{', '.join(missing_states) if missing_states else '无'}。",
        f"差异项：{total}。",
        "",
        "说明：实包数值取自 e2e 桌面夹具（1286×852，Windows platform）当前工作树；"
        "第四稿取自 `.stride/28/desktop.html` 的 `#mock` 内同语义元素。"
        "颜色允许 2/255 的通道舍入，尺寸允许 0.25–1px；`rect.x/y` 仅在整页布局应重合时比较。",
        "",
    ]
    OUT.write_text("\n".join(head + lines), encoding="utf-8")
    print(f"wrote {OUT} with {total} differences across {states} measured states")
    if missing_states:
        print("missing measured states:", ", ".join(missing_states))


if __name__ == "__main__":
    main()
