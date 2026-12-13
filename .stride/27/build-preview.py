"""Bundle the two existing home screens into a portable motion study."""
import base64
import io
import subprocess
from pathlib import Path

import imageio_ffmpeg
from PIL import Image, ImageDraw, ImageFont

here = Path(__file__).parent


def frame(name, time):
    output = subprocess.check_output([
        imageio_ffmpeg.get_ffmpeg_exe(), "-loglevel", "error", "-ss", time,
        "-i", str(here.parent / name), "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "-"
    ])
    return Image.open(io.BytesIO(output)).convert("RGB")


def bundle(image):
    data = io.BytesIO()
    image.save(data, "PNG", optimize=True)
    return "data:image/png;base64," + base64.b64encode(data.getvalue()).decode()


phone = frame("22/palette.mp4", "0.2")
desktop = frame("16/sidebar.mp4", "0.4")
assert phone.size == (390, 844) and desktop.size == (1286, 852)
ImageDraw.Draw(phone).rectangle((39, 140, 70, 182), phone.getpixel((100, 160)))
draw = ImageDraw.Draw(desktop)
draw.rectangle((705, 432, 855, 463), desktop.getpixel((900, 450)))
draw.text((783, 447), "Studio", anchor="mm", font=ImageFont.truetype("segoeui.ttf", 13), fill="#565656")
page = (here / "backgrounds.template.html").read_text(encoding="utf8")
page = page.replace("@PHONE@", bundle(phone)).replace("@DESKTOP@", bundle(desktop))
(here / "backgrounds.html").write_text(page, encoding="utf8")
before = page.index('<nav class="choices"')
after = page.index('<div class="tools">', before)
final = page[:before] + '<div class="finish"><i class="sample"></i>银灰磨砂</div>' + page[after:]
final = final.replace('   <button data-action="tour">连播</button>\n', '')
final = final.replace("启动背景对比", "启动定稿")
(here / "pearl.html").write_text(final, encoding="utf8")
