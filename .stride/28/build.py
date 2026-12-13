from pathlib import Path
from base64 import b64encode
from io import BytesIO
import subprocess
from PIL import Image, ImageDraw, ImageFont
import imageio_ffmpeg

root = Path(__file__).parent
page = (root / "desktop.template.html").read_text("utf8")
for asset in ["workspace.css", "workspace.js", "preferences.js", "models.js", "cards.js", "cards.css", "subagent.js", "subagent.css"]:
    page = page.replace("@" + asset + "@", (root / asset).read_text("utf8"))
logo = (root.parent / "22/offset.svg").read_text("utf8")
defs = logo[logo.index("<defs>"):logo.index('<filter id="surface">')] + "</defs>"
shape = logo[logo.index('<g transform="rotate'):logo.index('<path fill="#aaa"')]
page = page.replace("@LOGO@", defs + '<symbol id="bean" viewBox="0 0 100 100">' + shape + "</symbol>")

for name, source in [("home","16/sidebar"), ("draft","16/off"), ("thread","15/retention")]:
    output = subprocess.check_output([
        imageio_ffmpeg.get_ffmpeg_exe(), "-loglevel", "error", "-ss", "0.3",
        "-i", str(root.parent / (source + ".mp4")), "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "-"
    ])
    frame = Image.open(BytesIO(output)).convert("RGB")
    assert frame.size == (1286,852)
    draw = ImageDraw.Draw(frame)
    if name == "home":
        draw.rectangle((705,432,855,463), frame.getpixel((900,450)))
        draw.text((783,447),"Studio",anchor="mm",font=ImageFont.truetype("segoeui.ttf",13),fill="#565656")
    if name == "thread":
        draw.rectangle((757,156,1271,260), "white")
        draw.text((761,164),"PS > ",font=ImageFont.truetype("consola.ttf",14),fill="#444444")
    buf = BytesIO()
    frame.save(buf,"PNG",optimize=True)
    page = page.replace("@" + name + "@","data:image/png;base64,"+b64encode(buf.getvalue()).decode())

(root/"desktop.html").write_text(page,"utf8")
