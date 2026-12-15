"""Generates GhostPop's icon (.ico/.png) and installer wizard images.

Run:  python3 tools/make_icons.py
Requires Pillow. Outputs are committed, so this only needs re-running if the art changes.
"""
import os
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.path.join(ROOT, "src", "GhostPop", "Assets")
INSTALLER = os.path.join(ROOT, "src", "installer")
SS = 4  # supersampling factor for smooth edges

VIOLET_TOP = (132, 116, 255)
VIOLET_BOTTOM = (88, 70, 226)
EYE = (43, 35, 80)


def gradient(size, top, bottom):
    w, h = size
    img = Image.new("RGB", size, top)
    px = img.load()
    for y in range(h):
        t = y / max(1, h - 1)
        c = tuple(int(top[i] + (bottom[i] - top[i]) * t) for i in range(3))
        for x in range(w):
            px[x, y] = c
    return img


def ghost_mask(size, box):
    """White ghost silhouette inside `box` (x0, y0, x1, y1) on an L-mode mask."""
    mask = Image.new("L", size, 0)
    d = ImageDraw.Draw(mask)
    x0, y0, x1, y1 = box
    w = x1 - x0
    h = y1 - y0
    head_r = w / 2
    cx = x0 + w / 2
    head_cy = y0 + head_r
    foot_r = w / 6
    body_bottom = y1 - foot_r
    d.ellipse([x0, y0, x1, y0 + 2 * head_r], fill=255)
    d.rectangle([x0, head_cy, x1, body_bottom], fill=255)
    for i in range(3):
        fx = x0 + foot_r + i * 2 * foot_r
        d.ellipse([fx - foot_r, body_bottom - foot_r, fx + foot_r, body_bottom + foot_r], fill=255)
    return mask, (cx, head_cy, w, h)


def draw_face(img, cx, head_cy, w):
    d = ImageDraw.Draw(img)
    ew, eh = w * 0.115, w * 0.16
    for sx in (-1, 1):
        ex = cx + sx * w * 0.165
        ey = head_cy + w * 0.04
        d.ellipse([ex - ew / 2, ey - eh / 2, ex + ew / 2, ey + eh / 2], fill=EYE)
        # tiny eye shine
        r = ew * 0.22
        d.ellipse([ex - ew * 0.18 - r, ey - eh * 0.2 - r, ex - ew * 0.18 + r, ey - eh * 0.2 + r], fill=(255, 255, 255))
    mw, mh = w * 0.09, w * 0.1
    my = head_cy + w * 0.25
    d.ellipse([cx - mw / 2, my - mh / 2, cx + mw / 2, my + mh / 2], fill=EYE)


def app_icon(px):
    big = px * SS
    bg = gradient((big, big), VIOLET_TOP, VIOLET_BOTTOM)
    tile = Image.new("L", (big, big), 0)
    ImageDraw.Draw(tile).rounded_rectangle([0, 0, big - 1, big - 1], radius=int(big * 0.23), fill=255)
    out = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    out.paste(bg, (0, 0), tile)
    # ghost
    gw = big * 0.56
    gx0 = (big - gw) / 2
    gy0 = big * 0.17
    gy1 = big * 0.86
    mask, (cx, head_cy, w, _) = ghost_mask((big, big), (gx0, gy0, gx0 + gw, gy1))
    white = Image.new("RGBA", (big, big), (255, 255, 255, 255))
    out.paste(white, (0, 0), mask)
    draw_face(out, cx, head_cy, w)
    return out.resize((px, px), Image.LANCZOS)


def wizard_image(w, h):
    big = (w * SS, h * SS)
    img = gradient(big, VIOLET_TOP, VIOLET_BOTTOM).convert("RGBA")
    gw = big[0] * 0.62
    gx0 = (big[0] - gw) / 2
    gy0 = big[1] * 0.30
    gy1 = gy0 + gw * 1.23
    mask, (cx, head_cy, ww, _) = ghost_mask(big, (gx0, gy0, gx0 + gw, gy1))
    img.paste(Image.new("RGBA", big, (255, 255, 255, 255)), (0, 0), mask)
    draw_face(img, cx, head_cy, ww)
    return img.resize((w, h), Image.LANCZOS).convert("RGB")


def main():
    os.makedirs(ASSETS, exist_ok=True)
    os.makedirs(INSTALLER, exist_ok=True)
    sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256]
    imgs = {s: app_icon(s) for s in sizes}
    imgs[256].save(os.path.join(ASSETS, "ghost.ico"), sizes=[(s, s) for s in sizes],
                   append_images=[imgs[s] for s in sizes if s != 256])
    app_icon(512).save(os.path.join(ASSETS, "ghost.png"))
    app_icon(128).save(os.path.join(ROOT, "docs", "ghost.png"))
    wizard_image(164, 314).save(os.path.join(INSTALLER, "wizard-100.bmp"))
    wizard_image(328, 628).save(os.path.join(INSTALLER, "wizard-200.bmp"))
    for s, name in ((55, "wizard-small-100.bmp"), (110, "wizard-small-200.bmp")):
        tile = app_icon(s)
        flat = Image.new("RGB", (s, s), (255, 255, 255))
        flat.paste(tile, (0, 0), tile)
        flat.save(os.path.join(INSTALLER, name))
    print("icons written")


if __name__ == "__main__":
    main()
