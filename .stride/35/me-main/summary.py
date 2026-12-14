import json
from pathlib import Path

d = json.loads((Path(__file__).parent / "prod-styles.json").read_text(encoding="utf-8"))
for state in d["_states"]:
    print("==", state, d["_coverage"][state])
    for key in ["titlebar", "caption", "aside", "search", "compose", "send", "welcome", "brand", "recent", "chat", "bubble", "side", "panehead", "chooser", "sideToolHead", "tree", "document", "overlay", "overlayHead", "settingsModal", "settingsNav", "setting", "settingsScroll", "modelPicker", "modelSearch", "providerRow", "requestCard", "requestOption", "requestFootDark"]:
        value = d[state].get(key)
        if value:
            print(f"  {key:15s} rect={value['rect']} fs={value['font-size']} fw={value['font-weight']} bg={value['background-color']} r={value['border-radius']}")
