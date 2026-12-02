#!/usr/bin/env python3
"""Draws the site's icons and the link-preview image into public/. Usage: python3 tools/make_icons.py

The outputs are committed (they are part of the site, not generated data), so this only needs to run
again when the design changes. The drawing is original: a route line with a start point and stops in
the page's colours; no game artwork. public/icon.svg is the same drawing by hand; keep the two in step.

Needs Pillow and, for the preview image, the Arial fonts that ship with macOS (FONT_BOLD / FONT_REGULAR
below); on another system point those at any bold and regular TrueType font.
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

PUBLIC = Path(__file__).resolve().parent.parent / "public"
FONT_BOLD = "/System/Library/Fonts/Supplemental/Arial Bold.ttf"
FONT_REGULAR = "/System/Library/Fonts/Supplemental/Arial.ttf"

BG = "#10121a"
PANEL = "#161925"
LINE = "#2a2f42"
TEXT = "#eef0f6"
DIM = "#9097ab"
PINK = "#ff2e88"
TEAL = "#24d6c7"
YELLOW = "#ffd166"
PURPLE = "#b08cff"
GREEN = "#7ae582"
SS = 4  # supersampling: draw this many times larger, then shrink, for smooth edges


def dot(draw, x, y, r, fill, ring, ring_width):
    draw.ellipse([x - r, y - r, x + r, y + r], fill=ring)
    draw.ellipse([x - r + ring_width, y - r + ring_width, x + r - ring_width, y + r - ring_width], fill=fill)


def path(draw, points, colour, width):
    draw.line(points, fill=colour, width=width, joint="curve")
    for x, y in (points[0], points[-1]):
        draw.ellipse([x - width / 2, y - width / 2, x + width / 2, y + width / 2], fill=colour)


def icon(size, rounded=True, inset=0.0):
    """The icon at `size` px. inset shrinks the drawing towards the centre (maskable icons get cropped)."""
    n = 512 * SS
    image = Image.new("RGBA", (n, n), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    if rounded:
        draw.rounded_rectangle([0, 0, n - 1, n - 1], radius=112 * SS, fill=BG)
    else:
        draw.rectangle([0, 0, n, n], fill=BG)

    def p(x, y):
        return ((256 + (x - 256) * (1 - inset)) * SS, (256 + (y - 256) * (1 - inset)) * SS)

    k = (1 - inset) * SS
    stops = [p(136, 372), p(220, 250), p(300, 310), p(376, 150)]
    path(draw, stops, PINK, round(34 * k))
    dot(draw, *stops[1], 26 * k, YELLOW, BG, 8 * k)
    dot(draw, *stops[2], 26 * k, PURPLE, BG, 8 * k)
    dot(draw, *stops[0], 40 * k, TEAL, "#ffffff", 11 * k)
    dot(draw, *stops[3], 46 * k, PINK, "#ffffff", 12 * k)
    return image.resize((size, size), Image.LANCZOS)


def share():
    """The 1200x630 image chat apps show next to a link to the site."""
    w, h = 1200 * SS, 630 * SS
    image = Image.new("RGB", (w, h), BG)
    draw = ImageDraw.Draw(image)
    # the "map": a panel on the right with a route across it
    draw.rounded_rectangle([640 * SS, 60 * SS, 1140 * SS, 570 * SS], radius=28 * SS, fill=PANEL, outline=LINE, width=2 * SS)
    route = [(700, 500), (770, 410), (850, 450), (900, 340), (820, 260), (910, 170), (1010, 220), (1070, 130)]
    route = [(x * SS, y * SS) for x, y in route]
    path(draw, route, PINK, 12 * SS)
    colours = [YELLOW, PURPLE, GREEN, YELLOW, PINK, PURPLE]
    for (x, y), colour in zip(route[1:-1], colours):
        dot(draw, x, y, 15 * SS, colour, BG, 5 * SS)
    for x, y, colour in [(730, 180, YELLOW), (980, 420, GREEN), (1060, 330, PURPLE), (760, 300, GREEN), (1000, 510, YELLOW), (690, 380, PURPLE)]:
        dot(draw, x * SS, y * SS, 10 * SS, colour, BG, 4 * SS)  # collectibles off the drawn stretch
    dot(draw, *route[0], 22 * SS, TEAL, "#ffffff", 6 * SS)
    dot(draw, *route[-1], 24 * SS, PINK, "#ffffff", 6 * SS)

    bold = lambda size: ImageFont.truetype(FONT_BOLD, size * SS)
    regular = lambda size: ImageFont.truetype(FONT_REGULAR, size * SS)
    x = 70 * SS
    draw.text((x, 150 * SS), "GTA VI  ·  LEONIDA", font=bold(26), fill=TEAL)
    draw.text((x, 205 * SS), "Ruta de", font=bold(84), fill=TEXT)
    draw.text((x, 300 * SS), "coleccionables", font=bold(72), fill=TEXT)
    draw.text((x, 410 * SS), "Mapa interactivo y ruta rápida", font=regular(32), fill=DIM)
    draw.text((x, 452 * SS), "por carretera para recogerlos", font=regular(32), fill=DIM)
    draw.text((x, 540 * SS), "Proyecto de fans · datos de Open GTA 6 Map (CC BY 4.0)", font=regular(20), fill=DIM)
    return image.resize((1200, 630), Image.LANCZOS)


def main():
    icon(32).save(PUBLIC / "icon-32.png")
    icon(192).save(PUBLIC / "icon-192.png")
    icon(512).save(PUBLIC / "icon-512.png")
    # phones crop these to their own shape: square background, drawing kept inside the safe middle
    icon(512, rounded=False, inset=0.18).save(PUBLIC / "icon-maskable-512.png")
    icon(180, rounded=False, inset=0.08).convert("RGB").save(PUBLIC / "icon-180.png")
    share().save(PUBLIC / "share.png", optimize=True)
    for name in ("icon-32.png", "icon-192.png", "icon-512.png", "icon-maskable-512.png", "icon-180.png", "share.png"):
        print(f"{name}: {(PUBLIC / name).stat().st_size / 1024:.0f} kB")


if __name__ == "__main__":
    main()
