"""Polish pass: four sprites redrawn to read better as the big catch picture. Run, then clean.py."""
import math, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from px import Sprite

def gem_copper():
    # Native copper as a faceted metal nugget: flat lit planes split by dark facet lines, bright glints
    s = Sprite()
    s.poly('top', [(6, 13), (13, 6), (22, 7), (26, 12), (17, 15), (9, 16)]).ramp('top', 'c', 'c', 'c')
    s.poly('left', [(6, 13), (9, 16), (17, 15), (16, 26), (8, 23)]).ramp('left', 'W', 'W', 'W')
    s.poly('right', [(17, 15), (26, 12), (27, 21), (21, 26), (16, 26)]).ramp('right', 'w', 'w', 'w')
    s.render()
    s.on('top', 'Y', [(12, 9), (13, 8), (14, 8), (19, 9), (20, 9)])
    s.on('top', 'e', [(13, 9)])
    s.on('left', 'c', [(9, 18), (10, 19), (11, 20)])
    s.on('right', 'G', [(22, 20), (23, 20), (21, 23)])
    return s.outline()

def fish_seadragon():
    # A leafy sea dragon, upright like a seahorse: long snout, thick curled body, big leaf fronds
    s = Sprite()
    s.stroke('body', [(13, 7), (16, 13), (15, 20), (12, 25), (15, 29), (19, 27)], 3.2, 1.2)
    s.ell('head', 11, 6, 3.6, 2.8, -15).stroke('head', [(9, 7), (3, 9)], 1.1, 0.9)
    for i, (x, y, a) in enumerate(((19, 9, -30), (20, 15, 15), (8, 15, -150), (19, 21, 40), (8, 22, 200), (21, 29, 10))):
        s.ell(f'f{i}', x, y, 4.2, 2.0, a).ramp(f'f{i}', 'G', 'l', 'L')
    s.ramp('body', 'y', 'Y', 'S').ramp('head', 'y', 'Y', 'S').render()
    s.on('body', 'c', [(x, y) for x, y in s.where('body') if y % 4 == 0])
    s.put('k', [(11, 5)])
    return s.outline()

def fish_leviathan():
    # A sea serpent breaking the surface in humps, a frilled head with a glowing eye and teeth, splashes at the water line
    s = Sprite()
    s.stroke('body', [(1, 27), (5, 19), (10, 27)], 3.2).stroke('body', [(13, 27), (17, 18), (20, 12), (23, 9)], 3.6, 4.0)
    s.ell('head', 25, 9, 6, 4.4, -15)
    for i, (x, y) in enumerate(((5, 15), (16, 14), (20, 7), (24, 3))):
        s.poly(f'fr{i}', [(x - 2, y + 3), (x, y - 2), (x + 2, y + 3)]).ramp(f'fr{i}', 'a', 'A', 'A')
    for i, (x0, x1) in enumerate(((0, 12), (11, 22))):
        s.ell(f'sp{i}', (x0 + x1) / 2, 28.5, (x1 - x0) / 2, 1.8).ramp(f'sp{i}', 'T', 'a', 'A')
    s.ramp('body', 't', 'T', 'a').ramp('head', 't', 'T', 'a').render()
    s.on('head', 'k', [(x, 11) for x in range(23, 31)])
    s.on('head', 'e', [(24, 12), (26, 12), (28, 12), (30, 12)])
    s.put('R', [(26, 7), (27, 7)]); s.put('Y', [(26, 6)])
    s.outline()
    s.put('A', [(3, 25), (9, 25), (14, 25), (20, 26), (2, 24), (21, 25)])
    return s

def bug_longhorn():
    # A longhorn beetle on a diagonal: slim spotted shell, short legs, two very long banded antennae sweeping back
    s = Sprite()
    s.stroke('a1', [(9, 7), (16, 2), (25, 3), (30, 10), (31, 18)], 0.8).ramp('a1', 'N', 'N', 'Q')
    s.stroke('a2', [(7, 9), (2, 16), (3, 25), (8, 31)], 0.8).ramp('a2', 'N', 'N', 'Q')
    for k, t in enumerate((0.35, 0.55, 0.75)):
        cx, cy = 9 + 13 * t, 9 + 13 * t
        s.stroke(f'l{k}a', [(cx, cy), (cx + 4, cy - 3)], 0.6).stroke(f'l{k}b', [(cx, cy), (cx - 3, cy + 4)], 0.6)
        s.ramp(f'l{k}a', 'n', 'n', 'N').ramp(f'l{k}b', 'n', 'n', 'N')
    s.stroke('shell', [(12, 12), (23, 23)], 4.6, 3.6).circ('head', 8, 8, 2.8)
    s.ramp('shell', 'K', 'n', 'N').ramp('head', 'K', 'n', 'N').render()
    for t in ('a1', 'a2'): s.on(t, 'k', [(x, y) for x, y in s.where(t) if (x + y) % 3 == 0])
    s.on('shell', 'e', [(13, 12), (17, 17), (15, 19), (20, 20), (22, 24), (19, 15)])
    s.on('shell', 'k', [(13 + i, 14 + i) for i in range(10)])
    return s.outline()

for fn in (gem_copper, fish_seadragon, fish_leviathan, bug_longhorn): fn().save('items', fn.__name__)
print('ok')
