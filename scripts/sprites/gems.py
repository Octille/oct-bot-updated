"""The 25 gems and minerals (content/mining.ts), drawn with px.py. Run: python3 scripts/sprites/gems.py
Each gem gets a cut that suits it: brilliant, step-cut, cabochon, crystal cluster, cubes, shard, sphere."""
import math, os, shutil, sys
sys.path.insert(0, os.path.dirname(__file__))
from px import Sprite, ROOT

G = {}
def gem(fn): G[fn.__name__] = fn; return fn

def brilliant(d, m, l, glint='e'):
    """Front-view round brilliant: table, crown, pavilion (like the ruby)."""
    s = Sprite()
    s.poly('crown', [(9, 6), (23, 6), (28.5, 12), (3.5, 12)]).poly('pav', [(3.5, 12), (28.5, 12), (16, 28.5)])
    s.ramp('crown', m, m, m).ramp('pav', m, m, m).render()
    face = lambda pts, ch: [s.put(ch, [(x, y)]) for y in range(32) for x in range(32) if s.own[y][x] and _in(pts, x + .5, y + .5)]
    face([(12, 6), (20, 6), (22, 10), (10, 10)], l)
    face([(3.5, 12), (9, 6), (12, 6), (10, 10)], l)
    face([(16, 12), (28.5, 12), (16, 28.5)], d)
    face([(9.5, 12), (16, 12), (16, 28.5)], l)
    s.put(d, [(x, 12) for x in range(5, 28)])
    s.put(glint, [(13, 7), (14, 7), (13, 8)])
    return s.outline()

def _in(pts, x, y):
    ins = False
    for i in range(len(pts)):
        x1, y1 = pts[i]; x2, y2 = pts[(i + 1) % len(pts)]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1: ins = not ins
    return ins

def stepcut(d, m, l, sides=4, glint='e', w=12, h=13):
    """Top view of a step-cut gem: a bevel (lit top/left, shaded bottom/right), corner facet lines, a mid table."""
    s = Sprite()
    def shape(rw, rh):
        c = min(rw, rh) * (0.42 if sides == 8 else 0.2)
        return [(16 - rw + c, 16 - rh), (16 + rw - c, 16 - rh), (16 + rw, 16 - rh + c), (16 + rw, 16 + rh - c), (16 + rw - c, 16 + rh), (16 - rw + c, 16 + rh), (16 - rw, 16 + rh - c), (16 - rw, 16 - rh + c)]
    s.poly('outer', shape(w, h)).poly('table', shape(w - 4.5, h - 4.5))
    s.ramp('outer', m, m, m).ramp('table', m, m, m).render()
    for y in range(32):
        for x in range(32):
            if s.own[y][x] != 'outer': continue
            dx, dy = x + .5 - 16, y + .5 - 16
            # which side of the bevel: compare against the gem's own proportions
            top, left = -dy / h, -dx / w
            s.g[y][x] = l if max(top, left) > max(-top, -left) and (top > 0.55 or left > 0.55) else d if (-top > 0.55 or -left > 0.55) else m
            if abs(abs(dx) / w - abs(dy) / h) < 0.08: s.g[y][x] = d   # corner facet lines
    s.on('table', l, [(x, y) for x, y in s.where('table') if (x - 16) + (y - 16) < -6])
    s.on('table', glint, [(16 - w + 6, 16 - h + 6), (16 - w + 7, 16 - h + 6), (16 - w + 6, 16 - h + 7)])
    return s.outline()

def cabochon(d, m, l, rx=11, ry=9, specks=None, ang=0):
    s = Sprite()
    s.ell('stone', 16, 16, rx, ry, ang).ramp('stone', d, m, l).render()
    s.on('stone', 'e', [(10, 11), (11, 10), (12, 10), (10, 12)])
    if specks:
        for i, (x, y) in enumerate(s.where('stone')):
            if (x * 7 + y * 11) % 9 == 0: s.g[y][x] = specks[i % len(specks)]
    return s

def cluster(d, m, l, edge='e', shade='P'):
    s = Sprite()
    s.ell('rock', 16, 27.5, 13.5, 3.2).ramp('rock', 'n', 'N', 'N')
    for (x0, x1, top, bot) in ((4, 11, 12, 27), (21, 28, 9, 27), (12, 20, 3, 27)):
        mid = (x0 + x1) / 2
        s.poly(f'l{x0}', [(x0, top + 4), (mid, top), (mid, bot), (x0, bot)]).ramp(f'l{x0}', m, m, m)
        s.poly(f'r{x0}', [(mid, top), (x1, top + 4), (x1, bot), (mid, bot)]).ramp(f'r{x0}', d, d, d)
    s.render()
    for (x0, x1, top, bot) in ((4, 11, 12, 27), (21, 28, 9, 27), (12, 20, 3, 27)):
        for y in range(top + 3, bot - 2): s.g[y][x0 + 1] = edge
        s.g[top + 1][int((x0 + x1) / 2) - 1] = edge
    return s.outline()

@gem
def gem_quartz(): shutil.copy(os.path.join(ROOT, 'items', 'quartz.txt'), os.path.join(ROOT, 'items', 'gem_quartz.txt'))
@gem
def gem_ruby(): shutil.copy(os.path.join(ROOT, 'items', 'ruby.txt'), os.path.join(ROOT, 'items', 'gem_ruby.txt'))

@gem
def gem_emerald(): return stepcut('g', 'G', 'l', 8, 'L', 11, 13)
@gem
def gem_sapphire(): return brilliant('p', 'P', 'q', 'Q')
@gem
def gem_octite():
    s = stepcut('p', 'q', 'Q', 8, 'e', 13, 13)
    s.put('Q', [(16, 9), (16, 10), (9, 16), (10, 16), (22, 16), (23, 16), (16, 22), (16, 23)])  # eight rays
    return s
@gem
def gem_pyrite():
    s = Sprite()
    for i, (x, y, r) in enumerate(((11, 19, 7), (21, 13, 5.5), (21, 23, 4.5))):
        s.poly(f'top{i}', [(x - r, y - r * 0.5), (x, y - r), (x + r, y - r * 0.5), (x, y)]).ramp(f'top{i}', 'S', 'S', 'S')
        s.poly(f'lf{i}', [(x - r, y - r * 0.5), (x, y), (x, y + r), (x - r, y + r * 0.5)]).ramp(f'lf{i}', 'Y', 'Y', 'Y')
        s.poly(f'rt{i}', [(x, y), (x + r, y - r * 0.5), (x + r, y + r * 0.5), (x, y + r)]).ramp(f'rt{i}', 'y', 'y', 'y')
    s.render()
    return s.outline()
@gem
def gem_malachite():
    s = cabochon('g', 'G', 'l', 12, 9)
    for y in range(32):
        for x in range(32):
            if s.own[y][x] == 'stone' and int(math.dist((x, y), (4, 24)) ) % 4 == 0: s.g[y][x] = 'g'
    return s.outline()
@gem
def gem_turquoise():
    s = cabochon('T', 'a', 'A', 11, 10)
    s.on('stone', 'w', [(9, 15), (10, 16), (11, 16), (12, 17), (17, 12), (18, 13), (18, 14), (19, 15), (14, 21), (15, 21), (16, 22), (22, 19), (23, 20)])
    return s.outline()
@gem
def gem_azurite():
    s = cluster('t', 'T', 'a', 'A')
    return s
@gem
def gem_copper():
    s = Sprite()
    for i, (x, y, r) in enumerate(((14, 18, 7), (21, 13, 5), (9, 11, 4), (21, 22, 4.5), (11, 25, 3.5), (25, 8, 3))):
        s.circ('n', x, y, r)
    s.ramp('n', 'W', 'c', 'S').render()
    s.on('n', 'e', [(9, 14), (10, 13), (12, 13), (18, 10), (19, 9), (8, 9)])
    s.on('n', 'W', [(x, y) for x, y in s.where('n') if (x * 5 + y * 3) % 17 == 0])
    s.on('n', 'G', [(17, 23), (22, 25), (8, 25)])   # a little verdigris
    return s.outline()

@gem
def gem_amethyst(): return cluster('p', 'P', 'q', 'Q')
@gem
def gem_topaz():
    s = Sprite()
    s.circ('t', 16, 20, 9).poly('t', [(8, 16), (24, 16), (16, 3)])
    s.ramp('t', 'y', 'Y', 'S').render()
    for x, y in s.where('t'):
        if x > 16 and y > 12: s.g[y][x] = 'y'
    s.on('t', 'S', [(x, 13) for x in range(10, 23)] + [(12, 18), (11, 19)])
    s.on('t', 'e', [(13, 9), (13, 10), (12, 11)])
    return s.outline()
@gem
def gem_opal():
    s = cabochon('q', 'Q', 'e', 11, 9, specks=['a', 'c', 'Y', 'l', 'q'])
    return s.outline()
@gem
def gem_aquamarine(): return stepcut('T', 'a', 'A', 4, 'e', 10, 13)
@gem
def gem_starcrystal():
    s = Sprite()
    pts = []
    for i in range(10):
        r = 14 if i % 2 == 0 else 6
        a = math.radians(-90 + i * 36)
        pts.append((16 + r * math.cos(a), 17 + r * math.sin(a)))
    s.poly('star', pts).ramp('star', 'q', 'Q', 'e').render()
    s.on('star', 'e', [(x, y) for x, y in s.where('star') if abs(x - 16) + abs(y - 17) < 4])
    s.outline()
    s.put('Q', [(3, 4), (28, 6), (27, 28), (4, 27)])
    return s
@gem
def gem_obsidian():
    s = Sprite()
    s.poly('sh', [(13, 2), (22, 9), (24, 26), (14, 30), (7, 20), (9, 8)])
    s.ramp('sh', 'K', 'n', 'N').render()
    s.on('sh', 'e', [(10 + i // 3, 8 + i) for i in range(12)] + [(14, 4), (15, 5)])
    s.on('sh', 'n', [(17, y) for y in range(8, 26)])
    return s.outline()
@gem
def gem_garnet(): return stepcut('r', 'R', 'c', 8, 'c', 12, 11)
@gem
def gem_fireopal():
    s = cabochon('R', 'c', 'Y', 11, 9, specks=['Y', 'Y', 'R', 'S'])
    return s.outline()
@gem
def gem_sunstone():
    s = Sprite()
    for i in range(8):
        a = math.radians(i * 45)
        s.ell(f'ray{i}', 16 + 11 * math.cos(a), 16 + 11 * math.sin(a), 3, 1.6, i * 45).ramp(f'ray{i}', 'y', 'Y', 'Y')
    s.circ('sun', 16, 16, 8.5).ramp('sun', 'R', 'c', 'Y').render()
    s.on('sun', 'Y', [(x, y) for x, y in s.where('sun') if (x * 3 + y * 7) % 8 == 0])
    s.on('sun', 'S', [(12, 11), (13, 11), (12, 12)])
    return s.outline()
@gem
def gem_magmaheart():
    s = Sprite()
    s.circ('h', 11, 12, 7).circ('h', 21, 12, 7).poly('h', [(4.3, 14), (27.7, 14), (16, 28)])
    s.ramp('h', 'r', 'R', 'c').render()
    s.on('h', 'k', [(x, y) for x, y in s.where('h') if (x + y) % 6 == 0 and (x - y) % 4 == 0])
    s.on('h', 'Y', [(15, 12), (16, 13), (16, 14), (17, 15), (16, 16), (16, 17), (15, 18), (11, 15), (12, 16), (20, 11), (21, 12)])
    s.on('h', 'S', [(8, 9), (9, 8), (10, 8)])
    return s.outline()
@gem
def gem_moonstone():
    s = cabochon('N', 'Q', 'e', 10, 11)
    s.on('stone', 'q', [(x, y) for x, y in s.where('stone') if 13 < x < 22 and 14 < y < 22 and (x + y) % 2 == 0])
    return s.outline()
@gem
def gem_voidshard():
    s = Sprite()
    s.poly('sh', [(17, 1), (25, 12), (21, 30), (10, 25), (8, 11)])
    s.ramp('sh', 'p', 'P', 'q').render()
    s.on('sh', 'K', [(x, y) for x, y in s.where('sh') if (x * 3 + y * 5) % 7 == 0])
    s.on('sh', 'Q', [(x, y) for x, y in s.where('sh') if (x * 3 + y * 5) % 13 == 0])
    s.outline()
    s.put('Q', [(4, 6), (28, 20), (5, 26), (27, 4), (3, 16)])
    return s
@gem
def gem_blackpearl():
    s = Sprite()
    s.circ('p', 16, 16, 11).ramp('p', 'K', 'n', 'N').render()
    s.on('p', 'q', [(9, 10), (10, 9), (11, 9), (9, 11)])
    s.on('p', 'N', [(10, 10)])
    s.on('p', 'K', [(x, y) for x, y in s.where('p') if 16 < x and 16 < y and math.dist((x, y), (16, 16)) > 7])
    s.on('p', 'Q', [(10, 10)]); s.on('p', 'e', [(9, 10), (10, 9)])
    s.on('p', 'a', [(21, 13), (22, 14), (22, 15)]); s.on('p', 'q', [(13, 22), (14, 23), (15, 23)])
    return s.outline()
@gem
def gem_starmetal():
    s = Sprite()
    s.poly('m', [(8, 7), (20, 4), (28, 12), (26, 24), (14, 28), (4, 20)])
    s.ramp('m', 'n', 'N', 'e').render()
    s.on('m', 'n', [(x, y) for x, y in s.where('m') if (x * 5 + y * 3) % 11 == 0])
    s.on('m', 'Y', [(12, 12), (18, 9), (20, 18), (11, 21), (23, 14)])
    s.outline()
    s.put('Y', [(28, 3), (29, 2), (27, 2), (28, 1)])
    return s
@gem
def gem_octeye():
    s = Sprite()
    s.ell('white', 16, 16, 13, 9).ramp('white', 'N', 'Q', 'e')
    s.circ('iris', 16, 16, 7).ramp('iris', 'p', 'P', 'q')
    s.ell('pupil', 16, 16, 2, 5).ramp('pupil', 'k', 'k', 'k')
    s.render()
    s.put('e', [(13, 12), (14, 12), (13, 13)])
    s.on('iris', 'Y', [(x, y) for x, y in s.where('iris') if math.dist((x, y), (16, 16)) > 5.5 and (x + y) % 3 == 0])
    return s.outline()

if __name__ == '__main__':
    for name, fn in G.items():
        s = fn()
        if s: s.save('items', name)
    print('ok', len(G))
