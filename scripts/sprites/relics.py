"""Relics, treasures, fossils, crime loot and odd collectibles (48), drawn with px.py.
Run: python3 scripts/sprites/relics.py"""
import math, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from px import Sprite

R = {}
def item(fn): R[fn.__name__] = fn; return fn
BONE = ('s', 'S', 'e')
STONE = ('n', 'N', 'N')
GOLD = ('y', 'Y', 'S')

def coin(face, edge, mark, r=11):
    s = Sprite()
    s.ell('edge', 17, 17, r, r).ell('face', 15.5, 15.5, r - 1.5, r - 1.5)
    s.ramp('edge', *edge).ramp('face', *face).render()
    for a in range(0, 360, 20):
        t = math.radians(a); s.on('face', face[0], [(int(15.5 + (r - 3) * math.cos(t)), int(15.5 + (r - 3) * math.sin(t)))])
    mark(s)
    s.on('face', 'e', [(9, 10), (10, 9), (11, 9)])
    return s.outline()

# ---- odd collectibles
@item
def lost_sock():
    s = Sprite()
    s.poly('sock', [(11, 3), (21, 3), (21, 18), (26, 22), (24, 28), (14, 28), (11, 22)])
    s.ramp('sock', 'N', 'Q', 'e').render()
    s.on('sock', 'R', [(x, y) for x, y in s.where('sock') if y in (5, 6, 9, 10)])
    s.on('sock', 'N', [(x, y) for x, y in s.where('sock') if y > 24 or (x > 21 and y > 21)])
    return s.outline()

@item
def rubber_duck():
    s = Sprite()
    s.ell('body', 17, 21, 11, 7).circ('head', 12, 11, 5.5).ell('beak', 5, 12.5, 3.4, 1.8)
    s.ramp('body', 'y', 'Y', 'S').ramp('head', 'y', 'Y', 'S').ramp('beak', 'R', 'c', 'c').render()
    s.on('body', 'y', [(x, 20) for x in range(17, 25)] + [(17, 19), (24, 19)])
    s.put('k', [(11, 10)]); s.put('e', [(10, 9)])
    return s.outline()

@item
def old_coin():
    def anchor(s):
        s.on('face', 'w', [(15, y) for y in range(10, 22)] + [(13, 11), (14, 11), (16, 11), (17, 11), (14, 9), (15, 9), (16, 9)]
                         + [(11, 18), (11, 19), (12, 20), (13, 21), (14, 21), (16, 21), (17, 21), (18, 20), (19, 19), (19, 18)])
    return coin(('R', 'c', 's'), ('r', 'R', 'R'), anchor)

def old_coin():
    return coin(('W', 's', 'S'), ('w', 'W', 'W'), lambda s: s.on('face', 'w', [(13, 12), (14, 12), (15, 12), (13, 13), (13, 14), (14, 14), (15, 14), (15, 15), (15, 16), (13, 16), (14, 16), (17, 12), (18, 13), (18, 14), (17, 15), (18, 16)]))

@item
def golden_ticket():
    s = Sprite()
    s.poly('t', [(2, 9), (30, 6), (30, 12), (28, 14), (30, 16), (30, 22), (2, 25), (2, 19), (4, 17), (2, 15)])
    s.ramp('t', 'y', 'Y', 'S').render()
    s.on('t', 'y', [(x, y) for x, y in s.where('t') if x in (7, 25)])
    s.on('t', 'R', [(12, 14), (13, 14), (14, 14), (15, 13), (16, 13), (17, 13), (18, 13), (12, 17), (14, 17), (16, 16), (18, 16)])
    s.on('t', 'e', [(4, 10), (5, 10)])
    return s.outline()

@item
def v2_shirt():
    s = Sprite()
    s.poly('shirt', [(10, 4), (13, 6), (19, 6), (22, 4), (30, 10), (26, 15), (23, 13), (23, 28), (9, 28), (9, 13), (6, 15), (2, 10)])
    s.ramp('shirt', 'p', 'P', 'q').render()
    s.on('shirt', 'e', [(14, 7), (15, 8), (16, 9), (17, 8), (18, 7)])
    s.on('shirt', 'Y', [(15, 15), (16, 15), (15, 16), (16, 16), (14, 17), (17, 17)])    # the logo
    return s.outline()

@item
def v2_pants():
    s = Sprite()
    s.poly('pants', [(8, 4), (24, 4), (27, 29), (19, 29), (16, 13), (13, 29), (5, 29)])
    s.ramp('pants', 't', 'T', 'a').render()
    s.on('pants', 'Y', [(x, 6) for x in range(9, 24)])
    s.on('pants', 't', [(16, y) for y in range(7, 13)])
    return s.outline()

@item
def v2_cookie():
    s = Sprite()
    s.circ('c', 16, 16, 12).ramp('c', 'W', 's', 'S').render()
    s.on('c', 'w', [(10, 11), (11, 11), (19, 9), (20, 10), (14, 17), (15, 17), (21, 19), (22, 19), (11, 21), (17, 24)])
    s.outline()
    for x, y in ((25, 9), (26, 10), (24, 11)): s.g[y][x] = '.'
    s.put('k', [(24, 9), (25, 11)])
    return s

@item
def snowflake():
    s = Sprite()
    for a in range(0, 360, 60):
        t = math.radians(a)
        s.stroke('arm', [(16, 16), (16 + 13 * math.cos(t), 16 + 13 * math.sin(t))], 1.3, 1.0)
        for d in (6, 10):
            for da in (-40, 40):
                u = math.radians(a + da)
                x0, y0 = 16 + d * math.cos(t), 16 + d * math.sin(t)
                s.stroke('arm', [(x0, y0), (x0 + 3.5 * math.cos(u), y0 + 3.5 * math.sin(u))], 0.8)
    s.circ('arm', 16, 16, 2.6)
    s.ramp('arm', 'a', 'A', 'e').render()
    return s.outline()

# ---- dig treasures
@item
def dig_bottle():
    s = Sprite()
    s.ell('glass', 16, 21, 7, 8.5).poly('glass', [(13, 6), (19, 6), (19, 14), (13, 14)]).poly('cork', [(13.5, 2), (18.5, 2), (18.5, 6), (13.5, 6)])
    s.ell('note', 16, 22, 3.4, 5, 15)
    s.ramp('glass', 'T', 'a', 'A').ramp('cork', 'w', 'W', 's').ramp('note', 's', 'S', 'S').render()
    s.on('glass', 'e', [(11, 16), (11, 17), (11, 18), (14, 8)])
    return s.outline()

@item
def dig_arrowhead():
    s = Sprite()
    s.poly('a', [(16, 2), (25, 20), (19, 22), (16, 27), (13, 22), (7, 20)])
    s.ramp('a', 'n', 'N', 'Q').render()
    for x, y in s.where('a'):
        if x > 16: s.g[y][x] = 'n' if (x + y) % 3 else 'N'
    s.on('a', 'k', [(x, y) for x, y in s.where('a') if (x * 3 + y * 5) % 11 == 0])
    return s.outline()

@item
def dig_fossil():
    s = Sprite()
    s.ell('rock', 16, 16, 13, 11).ramp('rock', *STONE).render()
    for k in range(0, 500, 4):   # an ammonite pressed into the rock
        t = math.radians(k); r = 1 + k / 70
        s.on('rock', 'S', [(int(16 + r * math.cos(t)), int(16 + r * math.sin(t)))])
    for a in range(0, 360, 30):
        t = math.radians(a); s.on('rock', 's', [(int(16 + 7.5 * math.cos(t)), int(16 + 7.5 * math.sin(t)))])
    return s.outline()

@item
def dig_vase():
    s = Sprite()
    s.ell('v', 16, 19, 10, 9).poly('v', [(12, 6), (20, 6), (19, 11), (13, 11)]).ell('lip', 16, 5, 5.5, 1.8)
    s.ell('handle', 6, 14, 2, 4).ell('handle', 26, 14, 2, 4)
    s.ramp('v', 'W', 'c', 's').ramp('lip', 'W', 'c', 's').ramp('handle', 'W', 'W', 'c').render()
    s.on('v', 'k', [(x, y) for x, y in s.where('v') if y in (14, 24)])
    for x in range(9, 24, 4):   # eight-armed dancers, very small
        s.on('v', 'k', [(x, 18), (x, 19), (x - 1, 20), (x + 1, 20), (x, 17)])
    return s.outline()

@item
def dig_chest():
    s = Sprite()
    # Closed treasure chest: a domed lid over a box, gold bands, a lock, light catching the top
    s.poly('body', [(3, 15), (29, 15), (29, 29), (3, 29)]).ramp('body', 'w', 'W', 'W')
    s.ell('lid', 16, 15, 13, 8.5).ramp('lid', 'w', 'W', 's')
    s.render()
    for y in range(32):
        for x in range(32):
            if s.own[y][x] == 'lid' and y >= 15: s.own[y][x] = 'body'; s.g[y][x] = 'W'
    s.on('lid', 's', [(x, y) for x, y in s.where('lid') if y in (9, 10) and 8 < x < 24])
    for x in (7, 8, 24, 25):
        s.on('body', 'Y', [(x, y) for y in range(15, 29)]); s.on('lid', 'Y', [(x, y) for y in range(7, 15)])
    s.put('y', [(x, 15) for x in range(3, 29)])
    s.put('Y', [(14, 16), (15, 16), (16, 16), (17, 16), (14, 17), (17, 17), (14, 18), (15, 18), (16, 18), (17, 18)]); s.put('k', [(15, 17), (16, 17)])
    s.outline()
    s.put('Y', [(29, 5), (28, 4), (30, 4), (29, 3)])
    return s

@item
def dig_crown():
    s = Sprite()
    s.poly('c', [(4, 24), (4, 9), (10, 16), (16, 5), (22, 16), (28, 9), (28, 24)])
    s.poly('band', [(4, 22), (28, 22), (28, 27), (4, 27)])
    s.ramp('c', *GOLD).ramp('band', 'y', 'Y', 'Y').render()
    s.put('R', [(15, 24), (16, 24), (15, 25), (16, 25)]); s.put('a', [(8, 24), (9, 24)]); s.put('a', [(23, 24), (24, 24)])
    s.put('p', [(16, 12), (4, 10), (28, 10)])
    s.on('c', 'e', [(7, 18), (8, 17)])
    return s.outline()

@item
def dig_pipe():
    s = Sprite()
    s.stroke('stem', [(27, 9), (17, 15), (11, 17)], 1.4, 1.6)
    s.ell('bowl', 8, 18, 4.6, 6.5).ell('ash', 8, 12.5, 3, 1.2)
    s.ramp('stem', 's', 'S', 'S').ramp('bowl', 's', 'S', 'e').ramp('ash', 'K', 'n', 'n').render()
    s.outline()
    s.put('N', [(7, 9), (8, 7), (7, 5), (8, 3)])
    return s

@item
def dig_key():
    s = Sprite()
    s.circ('ring', 9, 9, 6.5).stroke('shaft', [(13, 13), (27, 27)], 1.8)
    s.stroke('bit', [(22, 22), (19, 25)], 1.4).stroke('bit', [(25, 25), (22, 28)], 1.4)
    s.ramp('ring', 'w', 'W', 'c').ramp('shaft', 'w', 'W', 'c').ramp('bit', 'w', 'W', 'W').render()
    s.clear(lambda x, y: math.dist((x, y), (9, 9)) < 3.2)
    s.g = [['.' if s.own[y][x] is None else s.g[y][x] for x in range(32)] for y in range(32)]
    s.on('ring', 'R', [(x, y) for x, y in s.where('ring') if (x + y) % 5 == 0])
    return s.outline()

@item
def dig_spoon():
    s = Sprite()
    s.stroke('h', [(26, 28), (14, 14)], 1.6, 1.2).ell('bowl', 9, 8, 5.5, 4, 45)
    s.ramp('h', 'n', 'N', 'e').ramp('bowl', 'n', 'N', 'e').render()
    s.on('bowl', 'e', [(7, 6), (8, 6), (7, 7)])
    s.on('h', 'Q', [(24, 26), (23, 25)])
    return s.outline()

@item
def dig_compass():
    s = Sprite()
    s.circ('case', 16, 17, 12).circ('face', 16, 17, 9).circ('ring', 16, 4, 2.6)
    s.ramp('case', 'y', 'Y', 'S').ramp('face', 'S', 'S', 'e').ramp('ring', 'y', 'Y', 'Y').render()
    s.clear(lambda x, y: math.dist((x, y), (16, 4)) < 1.2)
    s.g = [['.' if s.own[y][x] is None else s.g[y][x] for x in range(32)] for y in range(32)]
    s.on('face', 'R', [(16, y) for y in range(10, 17)] + [(15, 12), (17, 12)])
    s.on('face', 'n', [(16, y) for y in range(17, 24)])
    s.on('face', 'k', [(16, 17)])
    return s.outline()

@item
def dig_seal():
    s = Sprite()
    s.circ('wax', 16, 17, 11)
    for a in range(0, 360, 40):
        t = math.radians(a); s.circ('wax', 16 + 11 * math.cos(t), 17 + 11 * math.sin(t), 2.6)
    s.ell('ribbon', 10, 28, 2.6, 4, 20).ell('ribbon', 22, 28, 2.6, 4, -20)
    s.ramp('wax', 'r', 'R', 'c').ramp('ribbon', 'p', 'P', 'q').render()
    s.on('wax', 'r', [(x, y) for x, y in s.where('wax') if math.dist((x, y), (16, 17)) > 7 and math.dist((x, y), (16, 17)) < 8])
    s.on('wax', 'y', [(13, 15), (16, 12), (19, 15), (13, 16), (14, 16), (15, 16), (16, 16), (17, 16), (18, 16), (19, 16), (14, 19), (15, 19), (16, 19), (17, 19), (18, 19)])  # a little crown
    return s.outline()

@item
def dig_doubloon():
    return coin(GOLD, ('y', 'y', 'Y'), lambda s: s.on('face', 'y', [(15, y) for y in range(9, 22)] + [(x, 15) for x in range(9, 22)] + [(12, 12), (18, 12), (12, 18), (18, 18)]))

@item
def dig_goblet():
    s = Sprite()
    s.ell('cup', 16, 9, 10, 7).clear(lambda x, y: y < 6)
    s.poly('stem', [(14.5, 15), (17.5, 15), (17, 24), (15, 24)]).ell('base', 16, 26, 7.5, 2.6)
    s.ramp('cup', *GOLD).ramp('stem', *GOLD).ramp('base', *GOLD).render()
    s.on('cup', 'R', [(10, 9), (11, 9)]); s.on('cup', 'a', [(15, 10), (16, 10)]); s.on('cup', 'p', [(21, 9), (22, 9)])
    s.on('cup', 'y', [(x, 6) for x in range(7, 26)])
    return s.outline()

@item
def dig_siren():
    s = Sprite()
    s.stroke('tail', [(16, 18), (19, 24), (16, 29), (11, 30)], 3.0, 1.0).ell('fin', 9, 29, 3, 1.6, -20)
    s.ell('body', 16, 15, 3.6, 5).circ('head', 16, 7, 3.4)
    s.stroke('hair', [(13, 5), (10, 10), (11, 16)], 1.4).stroke('hair', [(19, 5), (22, 10), (21, 15)], 1.2)
    s.ell('base', 16, 30, 8, 1.6)
    for t in ('tail', 'fin', 'body', 'head', 'hair', 'base'): s.ramp(t, 'T', 'a', 'A')
    s.render()
    s.on('tail', 'T', [(x, y) for x, y in s.where('tail') if (x + y) % 3 == 0])
    s.put('t', [(15, 7), (17, 7)])
    return s.outline()

@item
def dig_trident():
    s = Sprite()
    s.stroke('shaft', [(16, 31), (16, 10)], 1.3)
    s.stroke('prong', [(10, 12), (10, 2)], 1.1).stroke('prong', [(22, 12), (22, 2)], 1.1).stroke('prong', [(16, 11), (16, 0.5)], 1.1)
    s.ell('prong', 16, 12, 7, 2)
    s.ramp('shaft', 'T', 'a', 'A').ramp('prong', *GOLD).render()
    s.put('S', [(10, 1), (22, 1), (16, 0)]); s.put('a', [(16, 12), (15, 12)])
    return s.outline()

@item
def dig_chart():
    s = Sprite()
    s.poly('paper', [(3, 6), (29, 4), (29, 26), (3, 28)])
    s.ell('roll', 3, 17, 2.4, 11.5).ell('roll', 29, 15, 2.4, 11.5)
    s.ramp('paper', 's', 'S', 'S').ramp('roll', 'W', 's', 's').render()
    s.on('paper', 'P', [(x, y) for x, y in s.where('paper') if math.dist((x, y), (12, 15)) < 4.5])   # an island
    s.on('paper', 'G', [(x, y) for x, y in s.where('paper') if math.dist((x, y), (12, 15)) < 2.5])
    s.on('paper', 'R', [(20, 18), (21, 19), (22, 20), (22, 18), (20, 20)])                          # X marks the spot
    s.on('paper', 'w', [(14 + i, 17 + i // 2) for i in range(0, 7, 2)])
    s.on('paper', 'p', [(24, 8), (25, 9), (24, 10), (23, 9)])                                       # a tiny octopus seal
    return s.outline()

# ---- crime loot
@item
def crime_watch():
    s = Sprite()
    s.stroke('chain', [(16, 7), (10, 3), (4, 5), (3, 11)], 0.8)
    s.circ('case', 17, 18, 10).circ('face', 17, 18, 7.5).circ('crown', 16, 7.5, 2)
    s.ramp('chain', 'y', 'Y', 'Y').ramp('case', *GOLD).ramp('face', 'S', 'e', 'e').ramp('crown', 'y', 'Y', 'Y').render()
    s.on('face', 'k', [(17, y) for y in range(13, 19)] + [(x, 18) for x in range(17, 22)])
    for a in range(0, 360, 90):
        t = math.radians(a); s.on('face', 'n', [(int(17 + 6 * math.cos(t)), int(18 + 6 * math.sin(t)))])
    return s.outline()

@item
def crime_ring():
    s = Sprite()
    s.ell('band', 16, 21, 10, 8).ramp('band', *GOLD)
    s.poly('gem', [(11, 6), (21, 6), (24, 10), (16, 17), (8, 10)]).ramp('gem', 'A', 'e', 'e')
    s.render()
    s.clear(lambda x, y: ((x - 16) / 7) ** 2 + ((y - 22) / 5.2) ** 2 <= 1)
    s.g = [['.' if s.own[y][x] is None else s.g[y][x] for x in range(32)] for y in range(32)]
    s.on('gem', 'a', [(x, y) for x, y in s.where('gem') if x > 17])
    s.outline()
    s.put('e', [(27, 4), (26, 3), (28, 3), (27, 2)])
    return s

@item
def crime_bond():
    s = Sprite()
    s.poly('paper', [(4, 5), (28, 5), (28, 27), (4, 27)]).ramp('paper', 'L', 'L', 'e')
    s.render()
    s.on('paper', 'G', [(x, y) for x, y in s.where('paper') if x in (6, 26) or y in (7, 25)])
    s.on('paper', 'g', [(x, 11) for x in range(9, 23)] + [(x, 14) for x in range(9, 20)] + [(x, 17) for x in range(9, 22)])
    s.on('paper', 'R', [(21, 20), (22, 20), (21, 21), (22, 21), (20, 22), (23, 22)])
    return s.outline()

@item
def crime_painting():
    s = Sprite()
    s.poly('frame', [(3, 3), (29, 3), (29, 29), (3, 29)]).poly('canvas', [(7, 7), (25, 7), (25, 25), (7, 25)])
    s.ramp('frame', *GOLD).ramp('canvas', 'g', 'G', 'G').render()
    # the Mona Octa: a purple octopus with a slight smile
    for x, y in s.where('canvas'):
        if math.dist((x, y), (16, 14)) < 4.5: s.g[y][x] = 'P'
        elif 18 < y < 25 and abs(x - 16) < 8 and (x % 3 == 0): s.g[y][x] = 'p'
    s.put('k', [(14, 14), (18, 14)]); s.put('R', [(15, 16), (16, 16), (17, 16)]); s.put('q', [(14, 11), (15, 11)])
    return s.outline()

# ---- fossils
def bone(s, tag, a, b, r=1.6):
    s.stroke(tag, [a, b], r)
    for p in (a, b):
        dx, dy = b[0] - a[0], b[1] - a[1]
        L = math.hypot(dx, dy); nx, ny = -dy / L, dx / L
        s.circ(tag, p[0] + nx * 1.6, p[1] + ny * 1.6, 1.6).circ(tag, p[0] - nx * 1.6, p[1] - ny * 1.6, 1.6)

@item
def fos_tooth():
    s = Sprite()
    s.poly('t', [(8, 8), (24, 8), (16, 30)]).ell('root', 16, 8, 8, 3.4)
    s.ramp('t', 'N', 'Q', 'e').ramp('root', 'w', 'W', 's').render()
    s.on('t', 'n', [(x, y) for x, y in s.where('t') if x > 17])
    s.on('t', 'N', [(x, y) for x, y in s.where('t') if (x + y) % 6 == 0 and (x < 13 or x > 19)])
    return s.outline()

@item
def fos_shell():
    s = Sprite()
    s.circ('s', 16, 16, 12).ramp('s', 's', 'S', 'e').render()
    for k in range(0, 700, 3):
        t = math.radians(k); r = 1 + k / 62
        s.on('s', 'W', [(int(16 + r * math.cos(t)), int(16 + r * math.sin(t)))])
    return s.outline()

@item
def fos_trilobite():
    s = Sprite()
    s.ell('head', 16, 7, 9, 5).ell('body', 16, 19, 7, 11)
    s.ramp('head', 'n', 'N', 'Q').ramp('body', 'n', 'N', 'Q').render()
    s.on('body', 'n', [(x, y) for x, y in s.where('body') if y % 3 == 0] + [(13, y) for y in range(9, 30)] + [(19, y) for y in range(9, 30)])
    s.put('k', [(12, 6), (20, 6)])
    return s.outline()

@item
def fos_wood():
    s = Sprite()
    # A petrified log: bark ridges along its length, growth rings on the cut end, a few mineral glints
    s.stroke('log', [(5, 24), (23, 10)], 6.5).ell('end', 24, 9.5, 5, 6.5, 40)
    s.ramp('log', 'w', 'W', 's').ramp('end', 'W', 's', 'S').render()
    for k in (-4, -1, 2, 5):
        s.on('log', 'w', [(int(5 + t * 18 / 20 + k * 0.6), int(24 - t * 14 / 20 + k * 0.8)) for t in range(0, 21)])
    for r in (1.5, 3, 4.5):
        for a in range(0, 360, 20):
            t = math.radians(a); s.on('end', 'W', [(int(24 + r * 0.8 * math.cos(t)), int(9.5 + r * math.sin(t)))])
    s.on('log', 'a', [(11, 18), (16, 16), (8, 22)])
    return s.outline()

@item
def fos_claw():
    s = Sprite()
    s.stroke('c', [(26, 28), (24, 16), (16, 6), (6, 5)], 4.2, 1.0)
    s.ramp('c', *BONE).render()
    s.on('c', 's', [(x, y) for x, y in s.where('c') if x + y > 34])
    return s.outline()

@item
def fos_egg():
    s = Sprite()
    s.ell('nest', 16, 26, 13, 4).ramp('nest', *STONE)
    s.ell('egg', 16, 15, 8.5, 11)
    s.ramp('egg', 's', 'S', 'e').render()
    s.on('egg', 'k', [(14, 12), (15, 13), (14, 14), (15, 15), (16, 16), (17, 15), (18, 17)])   # a crack
    s.on('egg', 'W', [(x, y) for x, y in s.where('egg') if (x * 5 + y * 7) % 13 == 0])
    return s.outline()

@item
def fos_amber():
    s = Sprite()
    # A clear amber drop with a mosquito caught inside: long legs, wings, a thin body
    s.circ('amber', 16, 18, 11).poly('amber', [(9, 11), (23, 11), (16, 2)])
    s.ramp('amber', 'y', 'Y', 'S').render()
    s.on('amber', 'k', [(12, 16), (13, 17), (14, 18), (15, 19), (16, 20), (17, 21), (13, 16), (14, 17), (15, 18)])   # body
    s.on('amber', 'k', [(11, 15), (12, 15), (11, 14)])                                          # head
    s.on('amber', 'e', [(15, 15), (16, 14), (17, 14), (16, 16), (18, 16), (19, 17)])           # wings
    s.on('amber', 'k', [(13, 20), (12, 22), (11, 24), (16, 22), (16, 24), (19, 21), (21, 23), (22, 25), (14, 14), (13, 12)])  # legs
    s.on('amber', 'e', [(10, 11), (10, 12), (11, 10)])
    return s.outline()

def skeleton_bg(s, kind='disc'):
    if kind == 'slab':
        s.poly('rock', [(2, 9), (27, 5), (29, 25), (5, 28)]).ramp('rock', 'n', 'N', 'N')
    elif kind == 'oval':
        s.ell('rock', 16, 16, 14.5, 10.5, -10).ramp('rock', 'W', 's', 's')
    else:
        s.ell('rock', 16, 16, 13.5, 13.5).ramp('rock', 't', 'T', 'T')

@item
def fos_archaeo():
    s = Sprite()
    skeleton_bg(s, 'oval')
    s.render()
    for a, b in (((8, 10), (20, 20)), ((20, 20), (28, 26)), ((14, 15), (6, 20)), ((14, 15), (4, 13)), ((16, 17), (24, 10))):
        s.stroke('bone', [a, b], 0.8)
    s.circ('bone', 7, 9, 2.4).ramp('bone', *BONE).render()
    for x, y in ((5, 14), (3, 16), (6, 20), (8, 22), (25, 9), (27, 11)): s.put('S', [(x, y)])   # feathers
    return s.outline()

@item
def fos_raptor():
    s = Sprite()
    skeleton_bg(s, 'slab')
    bone(s, 'bone', (8, 12), (20, 16), 1.2)
    s.stroke('bone', [(20, 16), (31, 12)], 0.8)          # the tail runs off the slab
    s.ell('bone', 4, 9, 4, 2.6, -10)                     # and so does the head
    for x in (11, 14, 17): s.stroke('bone', [(x, 14), (x - 1, 20)], 0.6)
    s.stroke('bone', [(16, 18), (14, 26)], 0.9).stroke('bone', [(19, 18), (20, 26)], 0.9)
    s.ramp('bone', *BONE).render()
    s.put('k', [(5, 9)])
    return s.outline()

@item
def fos_trex():
    s = Sprite()
    s.poly('skull', [(3, 12), (12, 5), (24, 5), (30, 10), (28, 17), (18, 18), (16, 26), (6, 24), (3, 18)])
    s.ramp('skull', *BONE).render()
    s.clear(lambda x, y: math.dist((x, y), (21, 10)) < 2.8)
    s.clear(lambda x, y: math.dist((x, y), (12, 11)) < 2.2)
    s.g = [['.' if s.own[y][x] is None else s.g[y][x] for x in range(32)] for y in range(32)]
    for x in range(6, 26, 3): s.on('skull', 'k', [(x, 18), (x, 19)])
    s.on('skull', 'e', [(x, 19 + (x % 2)) for x in range(7, 26, 3)])
    s.on('skull', 's', [(x, y) for x, y in s.where('skull') if y > 20])
    return s.outline()

@item
def fos_fern():
    s = Sprite()
    s.ell('ice', 16, 16, 13, 13).ramp('ice', 'a', 'A', 'e').render()
    s.on('ice', 'G', [(16, y) for y in range(6, 27)])
    for y in range(8, 26, 3):
        w = 8 - abs(y - 16) // 2
        s.on('ice', 'G', [(16 - i, y - i // 2) for i in range(1, w)] + [(16 + i, y - i // 2) for i in range(1, w)])
    s.on('ice', 'e', [(8, 8), (9, 7), (10, 7)])
    return s.outline()

@item
def fos_spearhead():
    s = Sprite()
    s.stroke('shaft', [(28, 30), (18, 17)], 1.4).ramp('shaft', 'w', 'W', 's')
    s.poly('head', [(17, 18), (4, 3), (12, 15)]).poly('head', [(17, 18), (4, 3), (15, 11)])
    s.ramp('head', 'n', 'N', 'Q').render()
    s.on('shaft', 's', [(18, 19), (19, 20), (20, 18)])   # binding
    s.on('head', 'k', [(x, y) for x, y in s.where('head') if (x * 3 + y * 5) % 9 == 0])
    return s.outline()

@item
def fos_bearskull():
    s = Sprite()
    # Side view: domed skull, a big eye socket, a nose hole, a row of teeth with fangs
    s.ell('skull', 13, 14, 11, 8.5).ell('snout', 24, 17, 6, 4.4).poly('jaw', [(6, 20), (26, 20), (24, 25), (8, 24)])
    s.ramp('skull', *BONE).ramp('snout', *BONE).ramp('jaw', 's', 's', 'S').render()
    s.clear(lambda x, y: math.dist((x, y), (16, 13)) < 3.2 or math.dist((x, y), (28, 15.5)) < 1.4)
    s.g = [['.' if s.own[y][x] is None else s.g[y][x] for x in range(32)] for y in range(32)]
    s.put('k', [(x, 20) for x in range(9, 27)])
    s.put('e', [(x, 19) for x in range(10, 27, 2)] + [(x, 21) for x in range(10, 26, 2)] + [(24, 22), (25, 22), (11, 22)])
    s.on('skull', 'W', [(6, 12), (7, 11), (8, 10)])
    return s.outline()

def fos_bearskull():
    s = Sprite()
    s.ell('skull', 14, 14, 12, 9).ell('snout', 25, 17, 5, 4)
    s.ramp('skull', *BONE).ramp('snout', *BONE).render()
    s.clear(lambda x, y: math.dist((x, y), (17, 12)) < 2.6)
    s.g = [['.' if s.own[y][x] is None else s.g[y][x] for x in range(32)] for y in range(32)]
    for x in range(14, 29, 3): s.on('snout', 'e', [(x, 21)]); s.on('skull', 'e', [(x, 22)])
    s.on('skull', 's', [(x, y) for x, y in s.where('skull') if y > 18])
    s.on('snout', 'k', [(29, 16)])
    return s.outline()

@item
def fos_horn():
    s = Sprite()
    s.stroke('h', [(6, 28), (12, 20), (16, 10), (15, 2)], 5.0, 0.9)
    s.ramp('h', 'w', 'W', 's').render()
    s.on('h', 'w', [(x, y) for x, y in s.where('h') if y % 4 == 0])
    return s.outline()

@item
def fos_beetle():
    s = Sprite()
    s.poly('ice', [(4, 6), (26, 3), (29, 24), (8, 29)]).ramp('ice', 'a', 'A', 'e').render()
    s.on('ice', 'k', [(x, y) for x, y in s.where('ice') if ((x - 16) / 5) ** 2 + ((y - 17) / 6.5) ** 2 <= 1])
    s.on('ice', 'p', [(x, y) for x, y in s.where('ice') if ((x - 16) / 4) ** 2 + ((y - 18) / 5) ** 2 <= 1])
    s.on('ice', 'k', [(16, y) for y in range(13, 24)] + [(10, 14), (22, 14), (9, 19), (23, 19), (10, 23), (22, 23)])
    s.on('ice', 'e', [(7, 7), (8, 7), (7, 8)])
    return s.outline()

@item
def fos_plesiosaur():
    s = Sprite()
    skeleton_bg(s, 'disc')
    s.stroke('bone', [(26, 20), (17, 18), (10, 12), (8, 5)], 1.0).circ('bone', 8, 4, 2)
    for x, y, a in ((14, 20, 30), (22, 22, -30), (13, 15, -30), (21, 15, 30)): s.ell('bone', x, y, 3.4, 1.2, a)
    for x in range(12, 26, 2): s.stroke('bone', [(x, 18), (x, 16)], 0.5)
    s.ramp('bone', *BONE).render()
    return s.outline()

@item
def fos_fang():
    s = Sprite()
    s.stroke('f', [(13, 3), (14, 16), (19, 30)], 4.0, 0.8)
    s.ramp('f', *BONE).render()
    s.on('f', 'w', [(x, y) for x, y in s.where('f') if y < 6])
    s.on('f', 's', [(x, y) for x, y in s.where('f') if x > 15 and y > 8])
    return s.outline()

@item
def fos_mammoth():
    s = Sprite()
    s.stroke('t', [(4, 28), (14, 26), (24, 18), (28, 8), (24, 3)], 3.8, 1.2)
    s.ramp('t', *BONE).render()
    s.on('t', 'W', [(x, y) for x, y in s.where('t') if (x + y) % 5 == 0])
    return s.outline()

@item
def fos_sabreskull():
    s = Sprite()
    s.ell('skull', 16, 11, 11, 8).ramp('skull', *BONE)
    s.poly('fang', [(11, 15), (14, 15), (12, 29)]).poly('fang', [(18, 15), (21, 15), (20, 29)]).ramp('fang', *BONE)
    s.render()
    s.clear(lambda x, y: math.dist((x, y), (11.5, 9)) < 2.3 or math.dist((x, y), (20.5, 9)) < 2.3)
    s.g = [['.' if s.own[y][x] is None else s.g[y][x] for x in range(32)] for y in range(32)]
    s.on('skull', 'k', [(15, 13), (16, 13), (17, 13)])
    s.on('skull', 's', [(x, y) for x, y in s.where('skull') if y > 15])
    return s.outline()

@item
def fos_wyrm():
    s = Sprite()
    s.poly('skull', [(2, 16), (12, 8), (22, 7), (28, 13), (26, 21), (14, 22), (4, 21)])
    for sgn, x0 in ((-1, 14), (1, 22)): s.stroke('horn', [(x0, 8), (x0 + 3, 3), (x0 + 7, 1)], 1.6, 0.6)
    s.ramp('skull', 'a', 'A', 'e').ramp('horn', 'a', 'A', 'e').render()
    s.clear(lambda x, y: math.dist((x, y), (19, 12)) < 2.4)
    s.g = [['.' if s.own[y][x] is None else s.g[y][x] for x in range(32)] for y in range(32)]
    s.on('skull', 'T', [(x, 21) for x in range(5, 26, 2)] + [(x, y) for x, y in s.where('skull') if y > 18 and x % 3 == 0])
    s.outline()
    s.put('a', [(19, 12)])   # a cold glow in the eye
    return s

if __name__ == '__main__':
    for name, fn in R.items(): fn().save('items', name)
    print('ok', len(R))
