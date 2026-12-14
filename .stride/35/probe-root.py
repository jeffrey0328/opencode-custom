import re

t = open(".stride/28/desktop.html", encoding="utf-8").read()
# print the <style> block selectors that include a body/app root color
for m in re.finditer(r"<style[^>]*>(.*?)</style>", t, re.S):
    css = m.group(1)
    for rule in re.finditer(r"([^{}]+)\{([^{}]*)\}", css):
        sel = rule.group(1).strip()
        body = rule.group(2)
        if re.match(r"^(html|body|\*|\.app|:root)", sel) or "font-family" in body and "14px" in body:
            print(sel, "=>", body.strip()[:400])
            print("--")
