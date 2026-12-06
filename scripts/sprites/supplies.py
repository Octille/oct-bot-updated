"""Materials (8 bases x 3 grades), seeds (20, from two templates + each crop's corner icon),
consumables (8) and crates (5), drawn with px.py. Run: python3 scripts/sprites/supplies.py"""
import math, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from px import Sprite, ROOT

def load(sub, name):
    rows = [r for r in open(os.path.join(ROOT, sub, name + '.txt')).read().split('\n')[1:] if r]
    return [list(r) for r in rows]

def save_grid(name, g):
    with open(os.path.join(ROOT, 'items', name + '.txt'), 'w') as f:
        f.write(f'{len(g[0])}x{len(g)}\n' + '\n'.join(''.join(r) for r in g) + '\n')

def stamp(g, small, ox, oy):
    for y, row in enumerate(small):
        for x, ch in enumerate(row):
            if ch != '.' and 0 <= oy + y < 32 and 0 <= ox + x < 32: g[oy + y][ox + x] = ch

# Grade badges (9x9): Fine = silver star, Flawless = gold star
STAR = ['....k....', '...kek...', 'kkkkekkkk', 'keeeeeeek', '.keeeeek.', '..keeek..', '.keekeek.', '.kek.kek.', '.kk...kk.']
def badge(fill):
    return [r.replace('e', fill) for r in STAR]

M = {}
def mat(fn): M[fn.__name__] = fn; return fn

@mat
def ore():
    s = Sprite()
    s.poly('rock', [(4, 18), (9, 8), (20, 5), (28, 12), (27, 24), (16, 28), (6, 25)]).ramp('rock', 'n', 'N', 'N').render()
    s.on('rock', 'c', [(11, 12), (12, 12), (12, 13), (19, 10), (20, 10), (21, 11), (15, 18), (16, 18), (16, 19), (22, 20), (23, 20), (10, 21), (11, 21)])
    s.on('rock', 'S', [(11, 11), (19, 9), (15, 17), (22, 19)])
    s.on('rock', 'n', [(x, y) for x, y in s.where('rock') if (x * 3 + y * 5) % 11 == 0])
    return s.outline()

@mat
def crystal():
    s = Sprite()
    for i, (x, b, h, w) in enumerate(((12, 27, 15, 4), (19, 27, 20, 4.5), (25, 27, 10, 3))):
        s.poly(f'l{i}', [(x - w, b), (x - w, b - h + 3), (x, b - h), (x, b)]).ramp(f'l{i}', 'A', 'A', 'A')
        s.poly(f'r{i}', [(x, b - h), (x + w, b - h + 3), (x + w, b), (x, b)]).ramp(f'r{i}', 'a', 'a', 'a')
    s.ell('base', 17, 28, 12, 2.4).ramp('base', 'n', 'N', 'N').render()
    s.put('e', [(9, 16), (9, 17), (16, 11), (16, 12)])
    return s.outline()

@mat
def scales():
    s = Sprite()
    for i, (x, y) in enumerate(((10, 10), (20, 9), (15, 17), (8, 21), (22, 20))):
        s.poly(f's{i}', [(x - 5, y), (x, y - 5), (x + 5, y), (x + 3.5, y + 5), (x - 3.5, y + 5)]).ramp(f's{i}', 'T', 'a', 'A')
    s.render()
    for i, (x, y) in enumerate(((10, 10), (20, 9), (15, 17), (8, 21), (22, 20))):
        s.on(f's{i}', 'e', [(x - 1, y - 2)]); s.on(f's{i}', 'T', [(x, y + 1), (x, y + 2), (x, y + 3)])
    return s.outline()

@mat
def shells():
    s = Sprite()
    # Two scallop shells: a fan of ribs spreading from a hinge at the bottom
    def scallop(tag, hx, hy, r, ramp):
        pts = [(hx, hy)] + [(hx + r * math.cos(math.radians(a)), hy - r * math.sin(math.radians(a))) for a in range(20, 161, 10)]
        s.poly(tag, pts).poly(tag, [(hx - 3, hy - 1), (hx + 3, hy - 1), (hx + 2, hy + 2), (hx - 2, hy + 2)])
        s.ramp(tag, *ramp)
    scallop('a', 11, 20, 10, ('c', 'S', 'e')); scallop('b', 22, 28, 9, ('W', 's', 'S'))
    s.render()
    for tag, hx, hy, r in (('a', 11, 20, 10), ('b', 22, 28, 9)):
        for a in range(35, 150, 22):
            t = math.radians(a)
            s.on(tag, 'R' if tag == 'a' else 'W', [(int(hx + d * math.cos(t)), int(hy - d * math.sin(t))) for d in range(3, int(r))])
    return s.outline()

@mat
def hide():
    s = Sprite()
    s.poly('h', [(6, 5), (12, 8), (20, 8), (26, 5), (24, 13), (27, 20), (22, 27), (16, 24), (10, 27), (5, 20), (8, 13)])
    s.ramp('h', 'w', 'W', 's').render()
    s.on('h', 'w', [(x, y) for x, y in s.where('h') if (x * 5 + y * 3) % 13 == 0])
    s.on('h', 's', [(11, 11), (12, 12), (17, 10)])
    return s.outline()

@mat
def bone():
    s = Sprite()
    s.stroke('b', [(8, 24), (24, 8)], 2.4)
    for x, y in ((6, 24), (8, 26), (24, 6), (26, 8)): s.circ('b', x, y, 2.6)
    s.ramp('b', 's', 'S', 'e').render()
    return s.outline()

@mat
def clay():
    s = Sprite()
    # A block of terracotta clay: lit top, shaded side, a thumb print and a wire-cut line
    s.poly('top', [(4, 12), (18, 6), (28, 11), (14, 17)]).poly('front', [(4, 12), (14, 17), (14, 28), (4, 23)]).poly('side', [(14, 17), (28, 11), (28, 22), (14, 28)])
    s.ramp('top', 'c', 'c', 'S').ramp('front', 'R', 'c', 'c').ramp('side', 'r', 'R', 'R').render()
    s.on('top', 'R', [(15, 11), (16, 11), (16, 12), (17, 12)])
    s.on('side', 'r', [(x, 19 - (x - 14) // 3) for x in range(15, 28)])
    s.on('top', 'S', [(9, 11), (10, 10)])
    return s.outline()

@mat
def wood():
    s = Sprite()
    for i, (y, x0, x1) in enumerate(((11, 4, 26), (18, 6, 28), (25, 3, 25))):
        s.stroke(f'l{i}', [(x0, y), (x1, y)], 3.2).ell(f'e{i}', x1, y, 2.4, 3.2)
        s.ramp(f'l{i}', 'w', 'W', 's').ramp(f'e{i}', 'W', 's', 'S')
    s.render()
    for i, (y, x0, x1) in enumerate(((11, 4, 26), (18, 6, 28), (25, 3, 25))):
        s.on(f'l{i}', 'w', [(x, y) for x in range(x0, x1, 3)])
        s.put('W', [(x1, y)])
    return s.outline()

# Seeds: a paper packet (land crops) or a little net pouch (tide spores), each with the crop's 12x12 icon
def packet(icon):
    s = Sprite()
    s.poly('p', [(6, 4), (26, 4), (26, 28), (6, 28)]).poly('fold', [(6, 4), (26, 4), (26, 8), (6, 8)])
    s.ramp('p', 's', 'S', 'S').ramp('fold', 'W', 's', 's').render()
    s.on('fold', 'w', [(x, 6) for x in range(8, 25, 2)])
    s.on('p', 'W', [(x, 25) for x in range(9, 24)])
    s.outline()
    stamp(s.g, icon, 10, 11)
    return s.g

def pouch(icon):
    s = Sprite()
    s.ell('bag', 16, 19, 11.5, 10).poly('neck', [(12, 5), (20, 5), (19, 10), (13, 10)])
    s.ramp('bag', 'T', 'a', 'A').ramp('neck', 'w', 'W', 's').render()
    s.on('bag', 'T', [(x, y) for x, y in s.where('bag') if (x + y) % 4 == 0 or (x - y) % 4 == 0])
    s.outline()
    stamp(s.g, icon, 10, 13)
    return s.g

# Consumables
C = {}
def cons(fn): C[fn.__name__] = fn; return fn

def bottle(liquid, extra=None):
    s = Sprite()
    s.ell('glass', 16, 20, 9.5, 9).poly('glass', [(13, 6), (19, 6), (19, 13), (13, 13)]).poly('cork', [(13.5, 2), (18.5, 2), (18.5, 6), (13.5, 6)])
    s.ell('liq', 16, 22, 8, 6.5)
    s.ramp('glass', 'N', 'Q', 'e').ramp('cork', 'w', 'W', 's').ramp('liq', *liquid).render()
    s.on('glass', 'e', [(9, 17), (9, 18), (9, 19), (14, 8)])
    if extra: extra(s)
    return s.outline()

@cons
def xp_boost():
    return bottle(('p', 'P', 'q'), lambda s: s.on('liq', 'Y', [(17, 17), (16, 18), (15, 19), (16, 20), (17, 21), (16, 22), (15, 23), (14, 24), (17, 19), (18, 19)]))

@cons
def coin_boost():
    s = Sprite()
    s.circ('coin', 13, 18, 10).ramp('coin', 'y', 'Y', 'S')
    s.poly('arrow', [(22, 2), (30, 10), (26, 10), (26, 17), (18, 17), (18, 10), (14, 10)]).ramp('arrow', 'G', 'l', 'L')
    s.render()
    s.on('coin', 'y', [(13, y) for y in range(13, 24)] + [(11, 14), (12, 14), (14, 14), (15, 14), (11, 18), (12, 18), (14, 18), (15, 18), (11, 22), (12, 22), (14, 22), (15, 22)])
    return s.outline()

@cons
def luck_potion():
    def clover(s):
        for cx, cy in ((15, 20), (18, 20), (16.5, 17.5), (16.5, 22.5)):
            s.on('liq', 'L', [(int(cx), int(cy)), (int(cx) + 1, int(cy))])
        s.on('liq', 'G', [(17, 24), (18, 25)])
    return bottle(('G', 'l', 'l'), clover)

@cons
def bank_note():
    s = Sprite()
    s.poly('n', [(2, 9), (30, 9), (30, 24), (2, 24)]).ramp('n', 'G', 'l', 'L').render()
    s.on('n', 'G', [(x, y) for x, y in s.where('n') if x in (4, 28) or y in (11, 22)])
    s.on('n', 'g', [(x, y) for x, y in s.where('n') if math.dist((x, y), (16, 16.5)) < 4])
    s.on('n', 'L', [(15, 15), (16, 15), (15, 16), (16, 18), (17, 18), (17, 17)])
    return s.outline()

@cons
def streak_freeze():
    s = Sprite()
    s.poly('top', [(6, 10), (17, 5), (28, 10), (17, 15)]).poly('left', [(6, 10), (17, 15), (17, 29), (6, 23)]).poly('right', [(17, 15), (28, 10), (28, 23), (17, 29)])
    s.ramp('top', 'A', 'e', 'e').ramp('left', 'a', 'A', 'A').ramp('right', 'T', 'a', 'a').render()
    s.on('left', 'c', [(11, 19), (12, 18), (12, 20), (13, 19), (12, 17)]); s.on('left', 'Y', [(12, 19)])   # a little flame, frozen in
    s.on('top', 'e', [(12, 9), (13, 8)])
    return s.outline()

@cons
def padlock():
    s = Sprite()
    s.stroke('shackle', [(9, 15), (9, 8), (16, 3), (23, 8), (23, 15)], 2.0)
    s.poly('body', [(5, 14), (27, 14), (27, 29), (5, 29)])
    s.ramp('shackle', 'n', 'N', 'Q').ramp('body', 'y', 'Y', 'S').render()
    s.put('k', [(15, 19), (16, 19), (17, 19), (15, 20), (16, 20), (17, 20), (16, 21), (16, 22), (16, 23)])
    return s.outline()

@cons
def guard_dog():
    s = Sprite()
    s.ell('ear', 7, 12, 3.4, 6, 20).ell('ear', 25, 12, 3.4, 6, -20)
    s.ell('head', 16, 15, 9.5, 9).ell('snout', 16, 21, 5.5, 4.4)
    s.poly('collar', [(7, 24), (25, 24), (24, 28), (8, 28)])
    s.ramp('ear', 'w', 'w', 'W').ramp('head', 'W', 's', 'S').ramp('snout', 's', 'S', 'e').ramp('collar', 'r', 'R', 'c').render()
    s.put('k', [(12, 14), (20, 14), (15, 19), (16, 19), (17, 19), (16, 20)]); s.put('e', [(12, 13), (20, 13)])
    s.put('Y', [(16, 27), (15, 28), (17, 28), (16, 29)])
    return s.outline()

@cons
def scratch_card():
    s = Sprite()
    s.poly('card', [(4, 4), (28, 4), (28, 28), (4, 28)]).ramp('card', 'p', 'P', 'q').render()
    for cx, cy in ((10, 11), (22, 11), (10, 21), (22, 21)):
        s.on('card', 'N', [(x, y) for x, y in s.where('card') if abs(x - cx) < 4 and abs(y - cy) < 3])
    s.on('card', 'Y', [(9, 11), (10, 10), (11, 11), (10, 12), (21, 21), (22, 20), (23, 21), (22, 22)])   # two scratched stars
    s.on('card', 'Q', [(x, 16) for x in range(6, 27)])
    return s.outline()

# Crates: the common crate's shape, recoloured and trimmed by rarity; gift and vote have their own look
def crate(wood, trim, top, gem=None, glow=None):
    g = load('items', 'crate_common')
    rep = {'w': wood[0], 'W': wood[1], 's': wood[2], 'S': top, 'n': trim}
    g = [[rep.get(ch, ch) for ch in row] for row in g]
    for (x, y) in ((4, 10), (5, 10), (26, 10), (27, 10), (4, 26), (5, 26), (26, 26), (27, 26)):
        g[y][x] = trim
    if gem:
        for x, y in ((15, 16), (16, 16), (15, 17), (16, 17)): g[y][x] = gem
        g[16][15] = 'e'
    if glow:
        for x, y in glow: g[y][x] = 'Y'
    return g

def gift():
    s = Sprite()
    s.poly('box', [(4, 12), (28, 12), (28, 29), (4, 29)]).poly('lid', [(3, 9), (29, 9), (29, 14), (3, 14)])
    s.ell('bow', 11, 6, 5, 3, 20).ell('bow', 21, 6, 5, 3, -20)
    s.ramp('box', 'r', 'R', 'c').ramp('lid', 'R', 'c', 'c').ramp('bow', 'y', 'Y', 'S').render()
    s.on('box', 'Y', [(x, y) for x, y in s.where('box') if 14 <= x <= 17]); s.on('lid', 'Y', [(x, y) for x, y in s.where('lid') if 14 <= x <= 17])
    s.put('y', [(15, 6), (16, 6), (15, 7), (16, 7)])
    return s.outline().g

def vote():
    s = Sprite()
    s.poly('box', [(4, 12), (28, 12), (28, 29), (4, 29)]).poly('top', [(4, 9), (28, 9), (28, 13), (4, 13)])
    s.poly('slip', [(11, 2), (21, 2), (21, 11), (11, 11)])
    s.ramp('box', 'p', 'P', 'q').ramp('top', 'P', 'q', 'Q').ramp('slip', 'S', 'e', 'e').render()
    s.put('k', [(x, 11) for x in range(10, 23)])
    s.on('slip', 'G', [(14, 6), (15, 7), (16, 8), (17, 7), (18, 6), (19, 5)])   # a tick on the ballot
    s.on('box', 'Q', [(14, 18), (15, 18), (16, 18), (17, 18), (14, 19), (17, 19), (14, 20), (15, 20), (16, 20), (17, 20)])
    return s.outline().g

if __name__ == '__main__':
    fine, flaw = badge('N'), badge('Y')
    for name, fn in M.items():
        g = fn().g
        save_grid(f'mat_{name}', g)
        for suffix, b in (('_f', fine), ('_x', flaw)):
            gg = [row[:] for row in g]
            stamp(gg, [list(r) for r in b], 22, 22)
            save_grid(f'mat_{name}{suffix}', gg)
    sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', '..'))
    tide = {'kelp', 'seagrapes', 'coral', 'oyster'}
    seeds = ['carrot', 'cabbage', 'garlic', 'strawberry', 'potato', 'tomato', 'corn', 'chili', 'pumpkin', 'watermelon', 'sunflower', 'grapes', 'pineapple', 'lotus', 'glowcap', 'goldapple', 'kelp', 'seagrapes', 'coral', 'oyster']
    for c in seeds:
        icon = load('mini', f'crop_{c}')
        save_grid(f'seed_{c}', pouch(icon) if c in tide else packet(icon))
    for name, fn in C.items(): fn().save('items', name)
    save_grid('crate_rare', crate(('t', 'T', 'a'), 'Q', 'A', gem='a'))
    save_grid('crate_epic', crate(('p', 'P', 'q'), 'Y', 'Q', gem='c'))
    save_grid('crate_legendary', crate(('y', 'Y', 'S'), 'R', 'e', gem='R', glow=[(2, 4), (29, 3), (30, 26), (1, 27), (16, 1)]))
    save_grid('crate_gift', gift())
    save_grid('crate_vote', vote())
    print('ok', len(M) * 3, len(seeds), len(C), 5)
