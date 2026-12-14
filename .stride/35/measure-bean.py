from PIL import Image


def ink(path, box, threshold=640):
    img = Image.open(path).convert("RGB")
    crop = img.crop(box)
    pixels = crop.load()
    xs = []
    ys = []
    for y in range(crop.height):
        for x in range(crop.width):
            r, g, b = pixels[x, y]
            if r + g + b < threshold:
                xs.append(x)
                ys.append(y)
    if not xs:
        return None
    return (min(xs) + box[0], min(ys) + box[1], max(xs) - min(xs) + 1, max(ys) - min(ys) + 1)


# The reference home brand icon sits left of the "黑豆" text; scan a window that excludes the text.
print("ref", ink(".stride/35/preview-candidate/inspection-1214a/ref-files.png", (470, 215, 580, 330)))
print("prod", ink(".stride/35/me-main/prod-home.png", (685, 230, 795, 335)))
