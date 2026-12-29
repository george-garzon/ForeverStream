"""Render the ForeverStream mark to PNG icons (Chrome needs PNG). Run: python3 scripts/make-icons.py"""
import math
from pathlib import Path
from PIL import Image, ImageDraw

S = 512
OUT = Path(__file__).resolve().parent.parent / "src" / "icons"

def lerp(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))

img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(img)
d.rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 9 / 32), fill=(23, 21, 58, 255))

# Lemniscate of Gerono-like loop, matching the SVG mark
cx, cy, ax, ay = S / 2, S / 2, S * 0.34, S * 0.15
pts = [(cx + ax * math.sin(t), cy + ay * math.sin(2 * t)) for t in [i / 400 * 2 * math.pi for i in range(401)]]
c1, c2 = (169, 156, 255), (242, 163, 107)
w = int(S * 0.075)
for i in range(len(pts) - 1):
    t = (pts[i][0] - (cx - ax)) / (2 * ax)
    d.line([pts[i], pts[i + 1]], fill=lerp(c1, c2, max(0, min(1, t))) + (255,), width=w)
    d.ellipse([pts[i][0] - w / 2, pts[i][1] - w / 2, pts[i][0] + w / 2, pts[i][1] + w / 2], fill=lerp(c1, c2, max(0, min(1, t))) + (255,))
r = S * 0.05
dx = cx + ax * 0.72
d.ellipse([dx - r, cy - r - ay * 0.95, dx + r, cy + r - ay * 0.95], fill=(255, 77, 46, 255))

OUT.mkdir(parents=True, exist_ok=True)
for size in (16, 32, 48, 128):
    img.resize((size, size), Image.LANCZOS).save(OUT / f"icon-{size}.png")
DESKTOP = Path(__file__).resolve().parents[2] / "desktop" / "assets"
DESKTOP.mkdir(parents=True, exist_ok=True)
img.save(DESKTOP / "icon.png")
img.resize((32, 32), Image.LANCZOS).save(DESKTOP / "tray.png")
print("icons written to", OUT)
