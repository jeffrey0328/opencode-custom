"""Sample matched regions in prototype vs product home screenshots and report ink colors."""
from PIL import Image
import sys

ref = Image.open(".stride/35/preview-candidate/inspection-1214a/ref-home.png").convert("RGB")
prod = Image.open(".stride/35/preview-fix/round2/r2-home.png").convert("RGB")

REGIONS = {
    "sidebar-search-placeholder": (60, 92, 120, 106),
    "sidebar-newchat-text": (52, 142, 96, 156),
    "sidebar-newchat-icon": (26, 142, 40, 156),
    "sidebar-ext-text": (52, 187, 84, 201),
    "sidebar-caption-project": (24, 234, 48, 246),
    "sidebar-project-name": (52, 351, 84, 365),
    "sidebar-session-title": (52, 391, 150, 405),
    "sidebar-session-time": (232, 391, 252, 405),
    "main-caption-home": (300, 24, 324, 38),
    "brand-name": (790, 196, 850, 220),
    "brand-sub": (790, 230, 870, 244),
    "chip-text": (460, 314, 492, 328),
    "composer-placeholder": (460, 350, 540, 366),
    "composer-plus": (462, 450, 476, 464),
    "composer-agent": (497, 450, 525, 464),
    "composer-model": (590, 450, 660, 464),
    "send-bg": (1080, 449, 1096, 465),
    "recent-heading": (443, 525, 492, 539),
    "recent-row-text": (470, 567, 600, 581),
    "recent-row-project": (1030, 567, 1052, 581),
    "recent-row-time": (1146, 567, 1168, 581),
    "bottom-more": (52, 817, 80, 831),
    "sidebar-bg": (150, 600, 160, 610),
    "main-bg": (700, 600, 710, 610),
    "composer-bg": (700, 380, 710, 390),
}


def ink(img, box, mode):
    px = [img.getpixel((x, y)) for x in range(box[0], box[2]) for y in range(box[1], box[3])]
    if mode == "bg":
        return max(px, key=lambda p: sum(p))
    return min(px, key=lambda p: sum(p))


for name, box in REGIONS.items():
    mode = "bg" if name.endswith("-bg") else "ink"
    a = ink(ref, box, mode)
    b = ink(prod, box, mode)
    d = max(abs(a[i] - b[i]) for i in range(3))
    print(f"{name:28s} proto=#{a[0]:02x}{a[1]:02x}{a[2]:02x} prod=#{b[0]:02x}{b[1]:02x}{b[2]:02x} delta={d}")