#!/usr/bin/env python3
"""Generate the macOS-style menu-bar glyphs of macw1y-lite.

GNOME Shell recolours *-symbolic.svg by forcing `fill` on every rect/circle/path,
so strokes turn into filled chords. Every glyph here is therefore built from
filled outlines only (even-odd holes, clip paths), never from strokes.

  python3 make-menubar-icons.py <extension>/icons
"""
import math
import sys
from pathlib import Path

OUT = Path(sys.argv[1] if len(sys.argv) > 1 else ".")
DIM = 0.25


def svg(size, body, w=None, h=None):
    w = w or size
    h = h or size
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" '
            f'viewBox="0 0 {w} {h}">{body}</svg>\n')


def f(x):
    return f"{x:.3f}".rstrip("0").rstrip(".")


# ---------------------------------------------------------------- Wi-Fi
def wifi(level, off=False):
    cx, cy = 9.0, 14.6
    a0, a1 = math.radians(-135), math.radians(-45)
    p = lambda r, a: (cx + r * math.cos(a), cy + r * math.sin(a))

    def band(r_in, r_out):
        h = (r_out - r_in) / 2
        o0, o1, i1, i0 = p(r_out, a0), p(r_out, a1), p(r_in, a1), p(r_in, a0)
        return (f"M{f(o0[0])} {f(o0[1])}A{f(r_out)} {f(r_out)} 0 0 1 {f(o1[0])} {f(o1[1])}"
                f"A{f(h)} {f(h)} 0 0 1 {f(i1[0])} {f(i1[1])}"
                f"A{f(r_in)} {f(r_in)} 0 0 0 {f(i0[0])} {f(i0[1])}"
                f"A{f(h)} {f(h)} 0 0 1 {f(o0[0])} {f(o0[1])}Z")

    r = 3.9
    w0, w1 = p(r, a0), p(r, a1)
    wedge = (f"M{f(cx)} {f(cy + 0.4)}L{f(w0[0])} {f(w0[1])}"
             f"A{f(r)} {f(r)} 0 0 1 {f(w1[0])} {f(w1[1])}Z")
    parts = [(wedge, level >= 1), (band(5.5, 7.6), level >= 2), (band(9.2, 11.3), level >= 3)]
    body = "".join(f'<path d="{d}" fill="#000"{"" if on and not off else f" opacity=\"{DIM}\""}/>'
                   for d, on in parts)
    if off:  # diagonal bar, as a filled rounded line
        body += '<rect x="8.1" y="0.6" width="1.8" height="16.8" rx="0.9" fill="#000" ' \
                'transform="rotate(-41 9 9)"/>'
    return svg(18, body)


# ---------------------------------------------------------------- Spotlight
def search():
    c, R, r = 7.4, 5.7, 4.05
    ring = (f"M{f(c - R)} {f(c)}a{R} {R} 0 1 0 {f(2 * R)} 0a{R} {R} 0 1 0 {f(-2 * R)} 0Z"
            f"M{f(c - r)} {f(c)}a{r} {r} 0 1 0 {f(2 * r)} 0a{r} {r} 0 1 0 {f(-2 * r)} 0Z")
    handle = '<rect x="13.1" y="9.1" width="2.3" height="7.6" rx="1.15" fill="#000" ' \
             'transform="rotate(-45 14.25 12.9)"/>'
    return svg(18, f'<path d="{ring}" fill="#000" fill-rule="evenodd"/>{handle}')


# ---------------------------------------------------------------- Control Center
def control_center():
    def capsule(x, y, w, h):
        r = h / 2
        return (f"M{f(x + r)} {f(y)}H{f(x + w - r)}a{f(r)} {f(r)} 0 0 1 0 {f(h)}"
                f"H{f(x + r)}a{f(r)} {f(r)} 0 0 1 0 {f(-h)}Z")

    def circle(cx, cy, r):
        return f"M{f(cx - r)} {f(cy)}a{r} {r} 0 1 0 {f(2 * r)} 0a{r} {r} 0 1 0 {f(-2 * r)} 0Z"

    t = 1.35
    top = capsule(1.5, 2.6, 15, 5.8) + capsule(1.5 + t, 2.6 + t, 15 - 2 * t, 5.8 - 2 * t) \
        + circle(4.4, 5.5, 1.75)
    bottom = capsule(1.5, 9.6, 15, 5.8) + circle(13.6, 12.5, 1.75)
    return svg(18, f'<path d="{top}" fill="#000" fill-rule="evenodd"/>'
                   f'<path d="{bottom}" fill="#000" fill-rule="evenodd"/>')


# ---------------------------------------------------------------- Focus (moon.fill)
def moon():
    (ax, ay, ar), (bx, by, br) = (8.6, 9.6, 6.6), (12.6, 5.4, 5.3)
    d = math.hypot(bx - ax, by - ay)
    a = (ar * ar - br * br + d * d) / (2 * d)
    h = math.sqrt(ar * ar - a * a)
    mx, my = ax + a * (bx - ax) / d, ay + a * (by - ay) / d
    p1 = (mx + h * (by - ay) / d, my - h * (bx - ax) / d)
    p2 = (mx - h * (by - ay) / d, my + h * (bx - ax) / d)
    path = (f"M{f(p1[0])} {f(p1[1])}A{ar} {ar} 0 1 0 {f(p2[0])} {f(p2[1])}"
            f"A{br} {br} 0 0 1 {f(p1[0])} {f(p1[1])}Z")
    return svg(18, f'<path d="{path}" fill="#000"/>')


# ---------------------------------------------------------------- Battery
def rrect(x, y, w, h, r):
    r = min(r, w / 2, h / 2)
    return (f"M{f(x + r)} {f(y)}H{f(x + w - r)}A{f(r)} {f(r)} 0 0 1 {f(x + w)} {f(y + r)}"
            f"V{f(y + h - r)}A{f(r)} {f(r)} 0 0 1 {f(x + w - r)} {f(y + h)}"
            f"H{f(x + r)}A{f(r)} {f(r)} 0 0 1 {f(x)} {f(y + h - r)}"
            f"V{f(y + r)}A{f(r)} {f(r)} 0 0 1 {f(x + r)} {f(y)}Z")


BOLT = [(13.9, 7.2), (9.2, 14.6), (12.6, 14.6), (11.4, 20.8), (16.1, 13.4), (12.7, 13.4)]


def bolt(scale=1.0):
    mx = sum(x for x, _ in BOLT) / len(BOLT)
    my = sum(y for _, y in BOLT) / len(BOLT)
    pts = [(mx + (x - mx) * scale, my + (y - my) * scale) for x, y in BOLT]
    return "M" + "L".join(f"{f(x)} {f(y)}" for x, y in pts) + "Z"


def battery(level, charging):
    # 28×28 canvas, battery 24.5×12.5 centred vertically: renders ~26×12 px
    x, y, w, h = 0.6, 7.75, 24.4, 12.5
    t = 1.15
    body = rrect(x, y, w, h, 3.9) + rrect(x + t, y + t, w - 2 * t, h - 2 * t, 2.9)
    nub = rrect(x + w + 0.9, 11.9, 1.7, 4.2, 0.85)
    ix, iy, iw, ih = x + 2.1, y + 2.1, w - 4.2, h - 4.2
    fw = iw * level / 100
    parts = [f'<path d="{body}" fill="#000" fill-rule="evenodd" opacity="0.42"/>',
             f'<path d="{nub}" fill="#000" opacity="0.42"/>']
    cls = ' class="error"' if level <= 10 and not charging else ""
    if fw > 0.3:
        fill = f'<path d="{rrect(ix, iy, max(fw, 1.6), ih, 1.9)}" fill="#000"{cls}'
        if charging:
            parts.append('<defs><clipPath id="k"><path clip-rule="evenodd" '
                         f'd="M0 0H28V28H0Z{bolt(1.45)}"/></clipPath></defs>')
            fill += ' clip-path="url(#k)"'
        parts.append(fill + "/>")
    if charging:
        parts.append(f'<path d="{bolt()}" fill="#000"/>')
    return svg(28, "".join(parts))


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for lvl in range(4):
        (OUT / f"wifi-{lvl}-symbolic.svg").write_text(wifi(lvl))
    (OUT / "wifi-off-symbolic.svg").write_text(wifi(0, off=True))
    (OUT / "search-symbolic.svg").write_text(search())
    (OUT / "control-center-symbolic.svg").write_text(control_center())
    (OUT / "focus-symbolic.svg").write_text(moon())
    bdir = OUT / "battery"
    bdir.mkdir(exist_ok=True)
    for lvl in range(0, 101, 5):
        for chg in (False, True):
            name = f"battery-{lvl:03d}{'-charging' if chg else ''}-symbolic.svg"
            (bdir / name).write_text(battery(lvl, chg))


if __name__ == "__main__":
    main()
