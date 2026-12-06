"""Longhorn beetle, top-down in the scarab/moonbug style: chunky glossy-black body (head, thorax, split wing
cases), pale spots, six short thick bent legs, solid banded antennae longer than the body.
  python3 scripts/sprites/longhorn.py <A|B> <out.txt>"""
import math, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from px import Sprite

def band(s, pts):
    """Solid 1 px antenna, light/dark bands every 2 px along its length (outlined later, so it reads as a solid line)."""
    path = []
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        n = int(max(abs(x1 - x0), abs(y1 - y0)) * 2) + 1
        path += [(round(x0 + (x1 - x0) * t / n), round(y0 + (y1 - y0) * t / n)) for t in range(n)]
    seen = []
    for p in path:
        if p not in seen: seen.append(p)
    for i, (x, y) in enumerate(seen):
        if 0 <= x < 32 and 0 <= y < 32 and s.g[y][x] == '.':
            s.g[y][x] = 'Q' if (i // 2) % 2 == 0 else 'N'

def build(option):
    s = Sprite()
    s.ell('shell', 16, 20, 6.6, 8.6).ell('thorax', 16, 10.5, 4.4, 3).circ('head', 16, 6.4, 2.7)
    s.ramp('shell', 'k', 'K', 'n').ramp('thorax', 'k', 'K', 'n').ramp('head', 'k', 'K', 'n').render()
    s.on('shell', 'N', [(12, 14), (12, 15), (13, 13), (11, 17), (11, 18)])
    s.on('thorax', 'N', [(13, 9), (14, 9)])
    s.on('shell', 'k', [(16, y) for y in range(13, 29)])
    for x, y in ((13, 18), (18, 17), (12, 23), (19, 22), (14, 26), (17, 26)):
        s.on('shell', 'e', [(x, y), (x + 1, y)]); s.on('shell', 'A', [(x, y + 1), (x + 1, y + 1)])
    # antennae first (1 px), routed outside the legs
    if option == 'A':
        band(s, [(14, 5), (10, 2), (5, 2), (2, 8), (1, 18), (2, 27), (4, 31)])
        band(s, [(18, 5), (22, 2), (27, 2), (30, 8), (31, 18), (30, 27), (28, 31)])
    else:
        band(s, [(14, 5), (9, 1), (3, 3), (1, 12), (2, 22), (5, 31)])
        band(s, [(18, 5), (22, 3), (25, 7), (26, 14), (27, 21), (30, 26)])
    # six short, thick, bent legs on top
    legs = Sprite()
    for sgn in (-1, 1):
        for k, (y, foot) in enumerate(((13, -2), (18, 1), (23, 3))):
            legs.stroke('leg', [(16 + sgn * 5, y), (16 + sgn * 9, y + foot * 0.4), (16 + sgn * 10, y + foot + 1.5)], 1.1, 0.9)
    legs.ramp('leg', 'K', 'n', 'N').render()
    for y in range(32):
        for x in range(32):
            if legs.g[y][x] != '.' and s.own[y][x] is None: s.g[y][x] = legs.g[y][x]; s.own[y][x] = 'leg'
    s.outline()
    return s

opt, out = sys.argv[1], sys.argv[2]
s = build(opt)
open(out, 'w').write('32x32\n' + '\n'.join(''.join(r) for r in s.g) + '\n')
print('ok', opt)
