"""Merge the per-state product measurements into prod-styles.json and map.md."""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
PROTO = json.loads((HERE.parent / "proto-styles.json").read_text(encoding="utf-8"))
STATES = ["home", "chat", "side-chooser", "side-files", "overlay", "settings", "picker", "question", "permission"]

NOTES = {
    "win": "原生 Windows 窗口控件，不在页面 DOM",
    "winSvg": "原生 Windows 窗口控件图标，不在页面 DOM",
}
INDEX_NOTES = {"launch2": "index 1", "answer": "index 0（第一条助手文本）"}

out = {
    "_source": "e2e 桌面夹具 windows-menu.html（platform desktop, os windows），smoke-project / RequestDocks 数据，1286×852",
    "_viewport": [1286, 852],
    "_states": STATES,
    "_map": {},
    "_missing": {},
}
coverage = {}
maps = {}

for state in STATES:
    values = json.loads((HERE / f"state-{state}.json").read_text(encoding="utf-8"))
    mapping = json.loads((HERE / f"map-{state}.json").read_text(encoding="utf-8"))
    required = [key for key, value in (PROTO.get(state) or {}).items() if value]
    selected = {key: values.get(key) for key in required}
    missing = [key for key in required if selected.get(key) is None]
    mapped = {}
    for key in required:
        selector = mapping.get(key)
        if selector and INDEX_NOTES.get(key):
            mapped[key] = f"{selector} ({INDEX_NOTES[key]})"
        elif selector:
            mapped[key] = selector
        else:
            mapped[key] = NOTES.get(key, None)
    out[state] = selected
    out["_map"][state] = mapped
    out["_missing"][state] = missing
    coverage[state] = {"required": len(required), "measured": len(required) - len(missing), "missing": missing}
    maps[state] = (required, mapped)

out["_coverage"] = coverage
(HERE / "prod-styles.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")

lines = [
    "# 产品侧计算样式取数映射（1286×852）",
    "",
    "入口：e2e 桌面夹具 `windows-menu.html`（platform desktop / os windows，VITE_OPENCODE_TEST_FIXTURES=1）。",
    "home/chat/side 状态用 `smoke-project` 的 mock 数据；question/permission 用 `RequestDocks` 的请求数据。",
    "JSON：`prod-styles.json`；截图：`prod-<state>.png`。",
    "",
    "## 覆盖率",
    "",
    "| 状态 | 第四稿键 | 已取 | 缺键 |",
    "| --- | --- | --- | --- |",
]
for state in STATES:
    entry = coverage[state]
    lines.append(f"| {state} | {entry['required']} | {entry['measured']} | {', '.join(entry['missing']) or '无'} |")

lines += ["", "## 映射表", ""]
for state in STATES:
    required, mapped = maps[state]
    lines.append(f"### {state}")
    lines.append("")
    lines.append("| 第四稿键 | 产品侧选择器 / 说明 |")
    lines.append("| --- | --- |")
    for key in required:
        value = mapped.get(key)
        lines.append(f"| `{key}` | {('`' + value + '`') if value and value.startswith(('.', '[', '#')) else (value or '（缺）')} |")
    lines.append("")

(HERE / "map.md").write_text("\n".join(lines), encoding="utf-8")
for state in STATES:
    print(state, coverage[state]["required"], "required;", coverage[state]["measured"], "measured; missing:", coverage[state]["missing"])
