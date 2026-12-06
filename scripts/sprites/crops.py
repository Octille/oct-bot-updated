"""The 28 crops (content/garden.ts), drawn with px.py. Run: python3 scripts/sprites/crops.py"""
import math, os, shutil, sys
sys.path.insert(0, os.path.dirname(__file__))
from px import Sprite, ROOT

S = {}
def crop(fn):
    S[fn.__name__] = fn
    return fn

def leaf_crown(s, cx, top, spread=1.0, tag='leaf'):
    s.ell(tag, cx - 3.5 * spread, top + 3, 4, 1.7, -35).ell(tag, cx + 3.5 * spread, top + 3, 4, 1.7, 35).ell(tag, cx, top + 1.5, 1.7, 3.2)
    s.ramp(tag, 'G', 'G', 'l')

@crop
def crop_carrot(): shutil.copy(os.path.join(ROOT, 'items', 'carrot.txt'), os.path.join(ROOT, 'items', 'crop_carrot.txt')); return None

@crop
def crop_cabbage():
    s = Sprite()
    s.ell('back', 9, 18, 7, 9, -20).ell('back', 23, 18, 7, 9, 20).ell('back', 16, 23, 11, 6)
    s.circ('head', 16, 16, 9.5)
    s.ramp('back', 'g', 'G', 'l').ramp('head', 'G', 'l', 'L').render()
    # leaf folds over the head
    for k in range(-2, 3):  # curved veins fanning from the base
        s.on('head', 'G', [(int(16 + k * 2.2 * (1 - (y - 9) / 16)), y) for y in range(10, 24)])
    s.on('head', 'L', [(13, 12), (12, 13), (14, 11)])
    return s.outline()

@crop
def crop_garlic():
    s = Sprite()
    s.ell('bulb', 16, 20, 10, 8.5).poly('bulb', [(12, 14), (20, 14), (17, 6), (15, 6)])
    s.stroke('neck', [(16, 7), (16, 3)], 1.2, 0.8)
    s.ramp('bulb', 'N', 'Q', 'e').ramp('neck', 's', 's', 'S').render()
    for x0 in (11, 16, 21):  # cloves
        s.on('bulb', 'q', [(x0 + (1 if x0 < 16 else -1 if x0 > 16 else 0) * int((y - 14) * 0.15), y) for y in range(15, 27)])
    s.put('w', [(13, 29), (15, 29), (17, 29), (19, 29), (14, 30), (18, 30)])
    return s.outline()

@crop
def crop_strawberry():
    s = Sprite()
    s.circ('berry', 12, 14, 7).circ('berry', 20, 14, 7).poly('berry', [(5.5, 15), (26.5, 15), (16, 30)])
    leaf_crown(s, 16, 4)
    s.ramp('berry', 'r', 'R', 'c').render()
    s.on('berry', 'Y', [(x, y) for y in range(12, 28, 4) for x in range(7 + (y // 4) % 2 * 2, 26, 4)])
    s.on('berry', 'S', [(9, 11), (10, 10), (11, 10)])
    return s.outline()

@crop
def crop_potato():
    s = Sprite()
    s.ell('p', 16, 17, 12.5, 8.5, -18).ell('p', 10, 19, 5, 5)
    s.ramp('p', 'w', 'W', 's').render()
    s.on('p', 'w', [(11, 14), (19, 12), (22, 18), (14, 21), (8, 18), (18, 22)])
    s.on('p', 's', [(12, 13), (20, 11), (23, 17)])
    return s.outline()

@crop
def crop_tomato():
    s = Sprite()
    s.ell('t', 16, 18, 12, 10.5)
    s.ell('leaf', 12, 8.5, 4, 1.4, 20).ell('leaf', 20, 8.5, 4, 1.4, -20).ell('leaf', 16, 9, 1.4, 3.5)
    s.stroke('stem', [(16, 7), (17, 3)], 1.0)
    s.ramp('t', 'r', 'R', 'c').ramp('leaf', 'G', 'G', 'l').ramp('stem', 'G', 'G', 'l').render()
    s.on('t', 'S', [(9, 13), (10, 12), (11, 12), (9, 14)])
    s.on('t', 'r', [(16, y) for y in range(20, 27)])
    return s.outline()

@crop
def crop_corn():
    s = Sprite()
    s.ell('husk', 10, 22, 4, 9, 35).ell('husk', 21, 23, 4, 8, -50)
    s.ell('cob', 16.5, 14.5, 12, 5.6, -45)
    s.ramp('husk', 'g', 'G', 'l').ramp('cob', 'y', 'Y', 'S').render()
    for (x, y) in s.where('cob'):
        if (x + y) % 3 == 0 and (x - y) % 2 == 0: s.g[y][x] = 'y'
    s.stroke('silk', [(26, 5), (28, 2)], 0.6); s.put('s', [(27, 4), (28, 3), (26, 3)])
    return s.outline()

@crop
def crop_chili():
    s = Sprite()
    s.stroke('pep', [(19, 9), (22, 17), (17, 25), (8, 28)], 3.6, 0.8)
    s.stroke('stem', [(19, 9), (19, 5), (22, 3)], 1.1)
    s.ell('cap', 19.5, 9, 3.5, 2, 15)
    s.ramp('pep', 'r', 'R', 'c').ramp('stem', 'G', 'G', 'l').ramp('cap', 'G', 'G', 'l').render()
    s.on('pep', 'S', [(18, 12), (19, 14), (19, 15)])
    return s.outline()

@crop
def crop_pumpkin():
    s = Sprite()
    for cx, rx in ((16, 6.5), (10, 6.5), (22, 6.5)): s.ell('pk', cx, 19, rx, 10)
    s.ell('mid', 16, 19, 5, 10)
    s.stroke('stem', [(16, 10), (17, 6), (20, 4)], 1.6, 1.1)
    s.ell('leaf', 22, 8, 4, 2, -25)
    s.ramp('pk', 'R', 'c', 's').ramp('mid', 'R', 'c', 's').ramp('stem', 'w', 'W', 's').ramp('leaf', 'G', 'G', 'l').render()
    return s.outline()

@crop
def crop_watermelon():
    s = Sprite()
    s.clear(lambda x, y: True)
    for y in range(32):
        for x in range(32):
            d = math.dist((x + .5, y + .5), (16, 9))
            if y + .5 >= 9 and d <= 14:
                s.own[y][x] = 'rind' if d > 12.4 else 'white' if d > 11.2 else 'flesh'
    s.ramp('rind', 'g', 'G', 'G').ramp('white', 'S', 'S', 'S').ramp('flesh', 'R', 'c', 'c').render()
    for y in range(32):
        for x in range(32):
            if s.own[y][x] == 'flesh' and y < 11: s.g[y][x] = 'c'
    s.on('flesh', 'k', [(10, 13), (16, 14), (22, 13), (13, 17), (19, 17), (16, 20)])
    s.on('rind', 'l', [(x, y) for (x, y) in s.where('rind') if (x * 3 + y) % 5 == 0])
    return s.outline()

@crop
def crop_sunflower():
    s = Sprite()
    for i in range(12):
        a = i * math.pi / 6
        s.ell('petal', 16 + 9.5 * math.cos(a), 16 + 9.5 * math.sin(a), 4.4, 2.0, math.degrees(a))
    s.circ('disk', 16, 16, 6.6)
    s.ramp('petal', 'y', 'Y', 'S').ramp('disk', 'w', 'W', 's').render()
    s.on('disk', 'w', [(x, y) for (x, y) in s.where('disk') if (x + 2 * y) % 3 == 0])
    return s.outline()

@crop
def crop_grapes():
    s = Sprite()
    G_PTS = ((10, 12), (16, 12), (22, 12), (13, 17), (19, 17), (16, 22), (16, 27), (19, 22.5), (13, 22.5))
    for i, (cx, cy) in enumerate(G_PTS):
        s.circ(f'g{i}', cx, cy, 3.4); s.ramp(f'g{i}', 'p', 'P', 'q')
    s.stroke('stem', [(16, 8), (17, 4), (20, 2)], 1.0)
    s.ell('leaf', 22, 5, 4.6, 2.2, -20)
    s.ramp('stem', 'w', 'W', 's').ramp('leaf', 'G', 'G', 'l').render()
    for cx, cy in ((10, 12), (16, 12), (22, 12), (13, 17), (19, 17), (16, 22), (16, 27), (19, 22.5), (13, 22.5)):
        s.put('Q', [(int(cx) - 2, int(cy) - 2)])
        s.on('g', 'p', [(int(cx) + 2, int(cy) + 2)])
    return s.outline()

@crop
def crop_pineapple():
    s = Sprite()
    for i, (tx, ty) in enumerate(((7, 5), (11, 2), (16, 1), (21, 2), (25, 5))):
        s.stroke(f'crown{i}', [(16, 12), ((16 + tx) / 2, (12 + ty) / 2 + 1), (tx, ty)], 1.8, 0.6)
        s.ramp(f'crown{i}', 'G', 'G', 'l')
    s.ell('body', 16, 21, 8.2, 9.5)
    s.ramp('body', 'y', 'Y', 'S').render()
    for (x, y) in s.where('body'):
        if (x + y) % 4 == 0 or (x - y) % 4 == 0: s.g[y][x] = 'y'
    s.on('body', 'S', [(11, 16), (12, 15)])
    return s.outline()

@crop
def crop_lotus(): return lotus('R', 'c', 'S', 'c', 'S', 'e', None)

def lotus(d, m, l, fd, fm, fl, centre):
    s = Sprite()
    s.ell('pad', 16, 26, 13.5, 4)
    # petals point up and out: left ones lean left (long axis down-right to up-left), right ones lean right
    for ang, cx, cy in ((30, 8, 19), (-30, 24, 19)): s.ell('side', cx, cy, 6.5, 2.6, ang)
    for ang, cx, cy in ((60, 11.5, 15), (-60, 20.5, 15)): s.ell('mid', cx, cy, 7.5, 3, ang)
    s.ell('front', 16, 15, 3.6, 8.5)
    if centre: s.circ('sun', 16, 20, 2.6)
    s.ramp('pad', 'g', 'G', 'l').ramp('side', d, m, l).ramp('mid', d, m, l).ramp('front', fd, fm, fl)
    if centre: s.ramp('sun', *centre)
    s.render()
    return s.outline()

@crop
def crop_glowcap():
    s = Sprite()
    s.ell('cap', 16, 12, 13, 8.5)
    s.clear(lambda x, y: y > 15 and s.own[int(y)][int(x)] == 'cap')
    s.ell('stem', 16, 22, 4, 8)
    s.ramp('stem', 's', 'S', 'S').ramp('cap', 'T', 'a', 'A').render()
    s.on('cap', 'e', [(10, 9), (11, 9), (10, 10), (19, 7), (20, 7), (22, 12), (14, 13), (15, 13)])
    s.on('cap', 'A', [(9, 9), (18, 7), (21, 12), (13, 13), (12, 8)])
    s.outline()
    s.put('A', [(4, 4), (28, 6), (27, 20), (5, 21)])  # glow motes
    return s

@crop
def crop_goldapple():
    s = Sprite()
    s.circ('a', 12, 18, 9).circ('a', 20, 18, 9).ell('a', 16, 23, 10, 7)
    s.stroke('stem', [(16, 10), (17, 5)], 1.1)
    s.ell('leaf', 21, 6.5, 4.5, 2, -25)
    s.ramp('a', 'y', 'Y', 'S').ramp('stem', 'w', 'W', 's').ramp('leaf', 'G', 'G', 'l').render()
    s.on('a', 'e', [(8, 13), (9, 12), (8, 14)])
    s.outline()
    s.put('e', [(27, 14), (28, 13), (28, 15), (29, 14), (4, 25)])
    return s

@crop
def crop_kelp():
    s = Sprite()
    s.stroke('k1', [(10, 30), (7, 22), (12, 14), (8, 4)], 2.4, 1.6)
    s.stroke('k2', [(17, 30), (20, 21), (15, 12), (19, 3)], 2.6, 1.6)
    s.stroke('k3', [(24, 30), (26, 23), (23, 16), (26, 9)], 2.2, 1.4)
    for t in ('k1', 'k2', 'k3'): s.ramp(t, 'g', 'G', 'l')
    s.render()
    for x, y in ((9, 18), (18, 16), (24, 20)): s.put('Y', [(x, y)]); s.put('y', [(x, y + 1)])
    return s.outline()

@crop
def crop_seagrapes():
    s = Sprite()
    s.stroke('stalk', [(16, 30), (15, 18), (17, 6)], 1.4, 1.0)
    s.stroke('stalk', [(15, 20), (9, 14)], 1.0).stroke('stalk', [(16, 14), (23, 9)], 1.0)
    for cx, cy in ((17, 5), (14, 7), (19, 8), (9, 13), (7, 16), (11, 16), (23, 8), (25, 11), (21, 11), (13, 22), (18, 23), (15, 25), (19, 18), (12, 19)):
        s.circ('bead', cx, cy, 2.1)
    s.ramp('stalk', 'G', 'G', 'l').ramp('bead', 'G', 'l', 'L').render()
    return s.outline()

@crop
def crop_coral():
    s = Sprite()
    s.stroke('c', [(16, 30), (16, 18), (12, 10), (11, 4)], 2.4, 1.4)
    s.stroke('c', [(16, 20), (21, 13), (22, 5)], 2.0, 1.3)
    s.stroke('c', [(14, 14), (8, 12), (5, 7)], 1.6, 1.1)
    s.stroke('c', [(20, 15), (26, 13), (27, 8)], 1.6, 1.1)
    s.ell('base', 16, 29, 7, 2.4)
    s.ramp('c', 'R', 'c', 'S').ramp('base', 'n', 'N', 'N').render()
    return s.outline()

@crop
def crop_oyster():
    s = Sprite()
    s.ell('lid', 16, 11, 12.5, 6, -12)
    s.ell('shell', 16, 21, 13, 7.5)
    s.ell('inside', 16, 19.5, 10, 4.5)
    s.circ('pearl', 16, 18.5, 3.6)
    s.ramp('lid', 'n', 'N', 'Q').ramp('shell', 'n', 'N', 'Q').ramp('inside', 'q', 'Q', 'Q').ramp('pearl', 'Q', 'e', 'e').render()
    for x in range(6, 27, 3): s.on('lid', 'n', [(x, 11 - (x - 16) // 5)])
    for x in range(5, 28, 3): s.on('shell', 'n', [(x, 25)])
    s.on('pearl', 'e', [(15, 16), (14, 17)])
    return s.outline()

# Hybrids: each mixes its two parents' looks (the art doesn't say which, the item names already hint)
@crop
def crop_tomtato():
    s = Sprite()
    s.ell('t', 16, 18, 12, 10.5)
    s.ell('leaf', 12, 8.5, 4, 1.4, 20).ell('leaf', 20, 8.5, 4, 1.4, -20).ell('leaf', 16, 9, 1.4, 3.5)
    s.ramp('t', 'r', 'R', 'c').ramp('leaf', 'G', 'G', 'l').render()
    for (x, y) in s.where('t'):
        if y > 19: s.g[y][x] = 'w' if (x + y) % 9 == 0 else ('W' if s.g[y][x] in 'Rc' else 'w')
    s.on('t', 'S', [(9, 13), (10, 12), (11, 12)])
    return s.outline()

@crop
def crop_firecorn():
    s = Sprite()
    s.ell('husk', 10, 22, 4, 9, 35).ell('husk', 21, 23, 4, 8, -50)
    s.ell('cob', 16.5, 14.5, 12, 5.6, -45)
    s.ell('flame', 26, 5, 3, 4.5, 30)
    s.ramp('husk', 'g', 'G', 'l').ramp('cob', 'r', 'R', 'c').ramp('flame', 'R', 'c', 'Y').render()
    for (x, y) in s.where('cob'):
        if (x + y) % 3 == 0 and (x - y) % 2 == 0: s.g[y][x] = 'Y'
    s.on('flame', 'Y', [(25, 5), (26, 6), (25, 6)])
    return s.outline()

@crop
def crop_pumpmelon():
    s = Sprite()
    for cx in (16, 10, 22): s.ell('pk', cx, 19, 6.5, 10)
    s.ell('mid', 16, 19, 5, 10)
    s.stroke('stem', [(16, 10), (17, 6), (20, 4)], 1.6, 1.1)
    s.ramp('pk', 'g', 'G', 'l').ramp('mid', 'g', 'G', 'l').ramp('stem', 'w', 'W', 's').render()
    for (x, y) in s.where('pk') + s.where('mid'):
        if x % 4 == 1 and s.g[y][x] in 'Gl': s.g[y][x] = 'L'
    return s.outline()

@crop
def crop_grapeberry():
    s = Sprite()
    pts = ((10, 12), (16, 12), (22, 12), (13, 17), (19, 17), (16, 22), (16, 27), (19, 22.5), (13, 22.5))
    for i, (cx, cy) in enumerate(pts): s.circ(f'g{i}', cx, cy, 3.4); s.ramp(f'g{i}', 'r', 'R', 'c')
    leaf_crown(s, 16, 2)
    s.render()
    for cx, cy in pts:
        s.put('S', [(int(cx) - 2, int(cy) - 2)]); s.on('g', 'Y', [(int(cx) + 1, int(cy))])
    return s.outline()

@crop
def crop_stinkleaf():
    s = Sprite()
    s.ell('leaf', 15, 20, 11, 6, -30)
    s.stroke('stem', [(6, 27), (3, 30)], 1.0)
    s.ramp('leaf', 'g', 'G', 'l').ramp('stem', 'g', 'g', 'G').render()
    s.on('leaf', 'g', [(6 + i, 26 - int(i * 0.6)) for i in range(18)])
    s.on('leaf', 'y', [(12, 18), (19, 19), (16, 23), (21, 14)])
    s.outline()
    for x0 in (13, 18, 23):  # stink lines
        s.put('l', [(x0 + (1 if (y // 2) % 2 else 0), y) for y in range(3, 10)])
    return s

@crop
def crop_sunlotus(): return lotus('y', 'Y', 'S', 'Y', 'S', 'e', ('R', 'c', 'c'))

@crop
def crop_goldpine():
    s = Sprite()
    for i, (tx, ty) in enumerate(((7, 5), (11, 2), (16, 1), (21, 2), (25, 5))):
        s.stroke(f'crown{i}', [(16, 12), ((16 + tx) / 2, (12 + ty) / 2 + 1), (tx, ty)], 1.8, 0.6)
        s.ramp(f'crown{i}', 'G', 'G', 'l')
    s.ell('body', 16, 21, 8.2, 9.5)
    [s.ramp(f'crown{i}', 'y', 'Y', 'S') for i in range(5)]; s.ramp('body', 'Y', 'S', 'e').render()
    for (x, y) in s.where('body'):
        if (x + y) % 4 == 0 or (x - y) % 4 == 0: s.g[y][x] = 'Y'
    s.outline()
    s.put('e', [(4, 14), (3, 15), (5, 15), (4, 16), (4, 13), (4, 17), (2, 15), (6, 15), (27, 24), (28, 23), (28, 25), (29, 24)])
    s.on('body', 'e', [(12, 16), (13, 15), (19, 22), (20, 21)])
    return s

@crop
def crop_moonbloom():
    s = Sprite()
    s.stroke('stem', [(16, 30), (15, 22), (16, 17)], 1.2)
    s.ell('leaf', 10, 25, 5, 2, 25)
    for i in range(6):
        a = i * math.pi / 3 + math.pi / 6
        s.ell('petal', 16 + 6 * math.cos(a), 12 + 6 * math.sin(a), 5, 2.6, math.degrees(a))
    s.circ('core', 16, 12, 3)
    s.ramp('stem', 'G', 'G', 'l').ramp('leaf', 'G', 'G', 'l').ramp('petal', 'P', 'q', 'Q').ramp('core', 'y', 'Y', 'Y').render()
    s.on('petal', 'e', [(12, 6), (13, 6), (11, 7)])
    s.outline()
    s.put('Q', [(27, 4), (5, 5), (28, 18)])
    return s

if __name__ == '__main__':
    for name, fn in S.items():
        s = fn()
        if s: s.save('items', name)
    print('ok', len(S))
