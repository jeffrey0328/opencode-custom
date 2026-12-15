"""Run D-scope real-app jobs from a UTF-8 JSON file, under the shared real.py lock.

python D-run.py jobs/D-settings.json
JSON: [{"out": "shots/D-r-x.png", "steps": ["eval:...", "text:外观", "wait:800", "dump"]}, ...]
Each job starts from the app home (reset) and opens the 更多 menu's 设置 via pointer events.
"""
import json
import sys

from playwright.sync_api import sync_playwright

import real

OPEN_SETTINGS = (
    "eval:(async()=>{const d=el=>{for(const k of ['pointerdown','mousedown','pointerup','mouseup','click'])"
    "el.dispatchEvent(new (k.startsWith('pointer')?PointerEvent:MouseEvent)(k,{bubbles:true,button:0,pointerType:'mouse'}))};"
    "d(document.getElementById('dropdownmenu-cl-10-trigger'));await new Promise(r=>setTimeout(r,700));"
    "d([...document.querySelectorAll('[role=menuitem]')].find(e=>e.innerText==='设置'));"
    "await new Promise(r=>setTimeout(r,1200));return 'ok'})()"
)

def to_eval(step):
    if step.startswith("sec:"):
        pick = "find"
        label = step[4:]
    elif step.startswith("secl:"):
        pick = "findLast"
        label = step[5:]
    elif step.startswith("row:"):
        return (
            "eval:(async()=>{const t=" + json.dumps(step[4:], ensure_ascii=False) + ";"
            "const rows=[...document.querySelectorAll('div,button')].filter(d=>d.innerText&&d.innerText.split('\\n')[0].trim()===t&&d.getBoundingClientRect().width>0&&d.getBoundingClientRect().x>380)"
            ".sort((a,b)=>a.innerText.length-b.innerText.length);const row=rows[0];if(!row)return 'missing row '+t;"
            "const btns=row.querySelectorAll('button');const el=row.tagName==='BUTTON'?row:(btns[btns.length-1]||row);el.click();"
            "await new Promise(r=>setTimeout(r,700));return 'ok row '+t})()"
        )
    else:
        return step
    label = json.dumps(label, ensure_ascii=False)
    return (
        "eval:(async()=>{const t=" + label + ";const el=[...document.querySelectorAll('button,[role=tab]')]."
        + pick + "(b=>b.innerText.trim()===t&&b.getBoundingClientRect().width>0);"
        "if(!el)return 'missing '+t;el.click();await new Promise(r=>setTimeout(r,600));return 'ok '+t})()"
    )


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    jobs = json.loads(open(sys.argv[1], encoding="utf-8").read())
    lock = real.locked()
    with sync_playwright() as p:
        browser = p.chromium.connect_over_cdp(f"http://127.0.0.1:{real.PORT}", no_defaults=True)
        page = next(pg for ctx in browser.contexts for pg in ctx.pages
                    if pg.url.startswith(("http", "oc:", "file:")) and "devtools" not in pg.url)
        for job in jobs:
            print("== " + job["out"], flush=True)
            real.reset(page)
            real.run(page, [OPEN_SETTINGS, "wait:300", *[to_eval(step) for step in job["steps"]]])
            if job["out"] != "-":
                page.screenshot(path=job["out"])
