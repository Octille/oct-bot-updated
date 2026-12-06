"""The 24 bugs (content/bugs.ts), drawn with px.py. Run: python3 scripts/sprites/bugs.py
Beetles are top-down (shell, thorax, head, six legs); fliers show their wings; the rest side-on."""
import math, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from px import Sprite

B = {}
def bug(fn): B[fn.__name__] = fn; return fn

def legs(s, ramp=('n', 'n', 'N'), cy=18, spread=9, w=0.8):
    for i, dy in enumerate((-4, 0, 4)):
        for sgn in (-1, 1):
            s.stroke(f'leg{i}{sgn}', [(16 + sgn * 3, cy + dy), (16 + sgn * spread, cy + dy - 2 + i * 1.5), (16 + sgn * (spread + 2), cy + dy + 2 + i)], w)
            s.ramp(f'leg{i}{sgn}', *ramp)

def beetle(shell, head=('K', 'n', 'N'), cy=19, rx=8.5, ry=9.5, split=True, legr=('n', 'n', 'N'), antenna=True):
    s = Sprite()
    legs(s, legr, cy - 1)
    if antenna:
        s.stroke('ant', [(14, 7), (11, 3), (9, 2)], 0.7).stroke('ant', [(18, 7), (21, 3), (23, 2)], 0.7).ramp('ant', *legr)
    s.ell('shell', 16, cy, rx, ry).ell('thorax', 16, cy - ry + 1, rx * 0.62, 3.2).circ('head', 16, cy - ry - 2.5, 2.8)
    s.ramp('shell', *shell).ramp('thorax', *head).ramp('head', *head).render()
    if split: s.on('shell', 'k', [(16, y) for y in range(cy - int(ry) + 3, cy + int(ry) + 1)])
    s.on('shell', 'e', [(12, cy - 5), (12, cy - 4), (13, cy - 6)])
    return s

@bug
def bug_ant():
    s = Sprite()
    legs(s, cy=17, spread=8, w=0.7)
    s.stroke('ant', [(15, 7), (12, 3)], 0.6).stroke('ant', [(17, 7), (20, 3)], 0.6).ramp('ant', 'n', 'n', 'N')
    s.ell('abd', 16, 24, 4.6, 5.5).ell('th', 16, 16, 2.6, 3.4).circ('head', 16, 9.5, 3.4)
    for t in ('abd', 'th', 'head'): s.ramp(t, 'r', 'R', 'c')
    s.render().on('abd', 'S', [(14, 21), (14, 22)]).on('head', 'S', [(15, 8)])
    return s.outline()

@bug
def bug_fly():
    s = Sprite()
    legs(s, cy=19, spread=7, w=0.6)
    s.ell('wing', 9, 13, 6, 3.4, 30).ell('wing', 23, 13, 6, 3.4, -30).ramp('wing', 'Q', 'e', 'e')
    s.ell('body', 16, 20, 4, 7).circ('head', 16, 11, 3.4)
    s.ramp('body', 'K', 'n', 'N').ramp('head', 'K', 'n', 'N').render()
    s.put('R', [(14, 10), (14, 11), (18, 10), (18, 11)])
    s.on('wing', 'N', [(x, y) for x, y in s.where('wing') if (x + y) % 4 == 0])
    s.on('body', 'N', [(x, y) for x, y in s.where('body') if y % 3 == 0])
    return s.outline()

@bug
def bug_snail():
    s = Sprite()
    s.poly('foot', [(2, 27), (29, 27), (27, 23), (6, 22)])
    s.stroke('foot', [(6, 23), (5, 15), (4, 11)], 1.8, 1.4).stroke('ten', [(5, 12), (3, 6)], 0.7).stroke('ten', [(6, 12), (8, 7)], 0.7)
    s.circ('shell', 17, 15, 9.5)
    s.ramp('foot', 'N', 'Q', 'Q').ramp('ten', 'N', 'N', 'N').ramp('shell', 'w', 'W', 's').render()
    for k in range(0, 600, 4):
        t = math.radians(k); r = 1 + k / 80
        s.on('shell', 'w', [(int(17 + r * math.cos(t)), int(15 + r * math.sin(t)))])
    s.put('k', [(3, 6), (8, 7)])
    return s.outline()

@bug
def bug_slug():
    s = Sprite()
    # Glossy brown-grey slug, two eye stalks with dark tips
    s.stroke('body', [(5, 22), (11, 19), (19, 20), (28, 24)], 4.6, 2.0)
    s.stroke('ten', [(6, 18), (4, 11)], 0.8).stroke('ten', [(9, 18), (10, 11)], 0.8)
    s.ramp('body', 'w', 'W', 's').ramp('ten', 'w', 'W', 'W').render()
    s.on('body', 'e', [(9, 18), (10, 17), (14, 17), (15, 17), (20, 18)])
    s.on('body', 'n', [(x, y) for x, y in s.where('body') if y > 23])
    s.put('k', [(4, 10), (10, 10)])
    return s.outline()

@bug
def bug_earwig():
    s = beetle(('w', 'W', 's'), ('w', 'w', 'W'), cy=15, rx=4.5, ry=7, split=False)
    s.stroke('pin', [(14, 22), (12, 28), (14, 31)], 1.0).stroke('pin', [(18, 22), (20, 28), (18, 31)], 1.0).ramp('pin', 'w', 'W', 'W')
    s.render()
    s.on('shell', 'w', [(x, y) for x, y in s.where('shell') if y % 3 == 0])
    return s.outline()

@bug
def bug_mite():
    s = Sprite()
    legs(s, ('c', 'c', 'c'), cy=17, spread=10, w=0.8)
    s.circ('body', 16, 18, 8.5).circ('head', 16, 9, 3)
    s.ramp('body', 'R', 'c', 'S').ramp('head', 'R', 'c', 'c').render()
    s.on('body', 'S', [(x, y) for x, y in s.where('body') if (x * 3 + y) % 7 == 0])
    s.put('k', [(15, 9), (17, 9)])
    return s.outline()

@bug
def bug_ladybug():
    s = beetle(('r', 'R', 'c'), cy=18, rx=10, ry=9.5)
    s.on('shell', 'k', [(11, 15), (12, 15), (11, 16), (20, 15), (21, 15), (21, 16), (10, 21), (11, 21), (21, 21), (22, 21), (14, 24), (18, 24)])
    s.put('e', [(14, 6), (18, 6)])
    return s.outline()

@bug
def bug_cricket():
    s = Sprite()
    s.stroke('leg', [(18, 20), (24, 12), (29, 25)], 1.3, 0.8).stroke('leg', [(12, 21), (10, 27)], 0.7).stroke('leg', [(16, 22), (17, 28)], 0.7)
    s.stroke('ant', [(6, 15), (3, 6), (7, 2)], 0.6).stroke('ant', [(7, 15), (8, 6), (13, 3)], 0.6)
    s.ell('body', 15, 19, 10, 4, -8).circ('head', 6, 18, 3.6)
    s.ramp('leg', 'g', 'G', 'G').ramp('ant', 'g', 'g', 'G').ramp('body', 'g', 'G', 'l').ramp('head', 'g', 'G', 'l').render()
    s.on('body', 'g', [(x, 18) for x in range(9, 24, 2)])
    s.put('k', [(5, 17)])
    return s.outline()

@bug
def bug_bee():
    s = Sprite()
    s.ell('wing', 11, 9, 5, 3.2, 30).ell('wing', 21, 9, 5, 3.2, -30).ramp('wing', 'Q', 'e', 'e')
    s.ell('body', 16, 19, 8.5, 7.5).circ('head', 8.5, 18, 3.8)
    s.ramp('body', 'y', 'Y', 'S').ramp('head', 'k', 'K', 'n').render()
    for x0 in (13, 18, 22): s.on('body', 'k', [(x0, y) for y in range(11, 27)] + [(x0 + 1, y) for y in range(11, 27)])
    s.put('k', [(25, 19), (26, 19)]); s.put('e', [(7, 17)])
    return s.outline()

@bug
def bug_caterpillar():
    s = Sprite()
    for i, (x, y) in enumerate(((25, 22), (21, 19), (17, 17), (13, 18), (9, 20))):
        s.circ(f'seg{i}', x, y, 3.8).ramp(f'seg{i}', 'G', 'l', 'L')
    s.circ('head', 5, 18, 4).ramp('head', 'G', 'l', 'L')
    s.render()
    for i, (x, y) in enumerate(((25, 22), (21, 19), (17, 17), (13, 18), (9, 20))):
        s.put('Y', [(x, y - 1)]); s.put('k', [(x - 1, y + 4), (x + 1, y + 4)])
    s.put('k', [(3, 17), (6, 17)]); s.put('k', [(3, 13), (2, 12), (6, 13), (7, 12)])
    return s.outline()

@bug
def bug_spider():
    s = Sprite()
    for i, a in enumerate((-60, -25, 15, 50)):
        for sgn in (-1, 1):
            r = math.radians(a)
            s.stroke(f'l{i}{sgn}', [(16, 15), (16 + sgn * 9 * math.cos(r), 15 + 9 * math.sin(r) - 3), (16 + sgn * 14 * math.cos(r), 15 + 13 * math.sin(r) + 2)], 0.8)
            s.ramp(f'l{i}{sgn}', 'w', 'w', 'W')
    s.circ('ceph', 16, 12, 3.8).ell('abd', 16, 21, 6, 6.5)
    s.ramp('ceph', 'w', 'W', 's').ramp('abd', 'w', 'W', 's').render()
    s.on('abd', 'S', [(16, 18), (15, 19), (17, 19), (16, 20), (14, 22), (18, 22), (16, 23)])
    s.put('k', [(15, 10), (17, 10)])
    return s.outline()

@bug
def bug_shieldbug():
    s = Sprite()
    legs(s, cy=17)
    s.poly('shield', [(6, 10), (26, 10), (22, 26), (16, 30), (10, 26)]).circ('head', 16, 7, 3)
    s.ramp('shield', 'G', 'l', 'L').ramp('head', 'G', 'G', 'l').render()
    s.on('shield', 'g', [(x, y) for x, y in s.where('shield') if abs(x - 16) < 1 and y > 15])
    s.on('shield', 'Y', [(11, 13), (21, 13)])
    return s.outline()

@bug
def bug_butterfly():
    s = Sprite()
    for sgn in (-1, 1):
        s.poly('wing', [(16 + sgn * 1.5, 15), (16 + sgn * 6, 4), (16 + sgn * 13, 2), (16 + sgn * 15.5, 6), (16 + sgn * 14, 13), (16 + sgn * 1.5, 17)])
        s.poly('wing2', [(16 + sgn * 1.5, 17), (16 + sgn * 12, 16), (16 + sgn * 13, 22), (16 + sgn * 9, 28), (16 + sgn * 4, 26), (16 + sgn * 1.5, 21)])
    s.ell('body', 16, 17, 1.6, 8.5).stroke('ant', [(15, 9), (12, 3)], 0.6).stroke('ant', [(17, 9), (20, 3)], 0.6)
    s.ramp('wing', 'R', 'c', 'Y').ramp('wing2', 'R', 'c', 'Y').ramp('body', 'K', 'n', 'n').ramp('ant', 'n', 'n', 'n').render()
    for sgn in (-1, 1):
        s.on('wing', 'k', [(x, y) for x, y in s.where('wing') if abs(x - 16) > 12 or y < 4])          # dark tips
        s.on('wing', 'e', [(16 + sgn * 13, 4), (16 + sgn * 14, 6), (16 + sgn * 13, 8)])                # white dots on the tips
        s.on('wing', 'r', [(16 + sgn * d, 9 - d // 3) for d in range(3, 11)])                          # veins
        s.on('wing2', 'r', [(16 + sgn * d, 18 + d // 2) for d in range(3, 9)])
    return s.outline()

@bug
def bug_dragonfly():
    s = Sprite()
    for sgn in (-1, 1):
        s.ell('wing', 16 + sgn * 8, 10, 8, 2.6, sgn * -8).ell('wing', 16 + sgn * 8, 15, 7.5, 2.4, sgn * 8)
    s.stroke('body', [(16, 9), (16, 30)], 1.5, 1.0).circ('head', 16, 7, 2.8)
    s.ramp('wing', 'A', 'A', 'e').ramp('body', 'T', 'a', 'A').ramp('head', 'T', 'a', 'A').render()
    s.on('wing', 'a', [(x, y) for x, y in s.where('wing') if (x + y) % 5 == 0])
    s.on('body', 'T', [(16, y) for y in range(12, 30, 3)])
    s.put('k', [(15, 6), (17, 6)])
    return s.outline()

@bug
def bug_centipede():
    s = Sprite()
    pts = [(27, 27), (24, 22), (20, 19), (15, 18), (10, 16), (7, 12), (6, 7)]
    for i, (x, y) in enumerate(pts):
        s.stroke(f'lg{i}', [(x - 4, y + 2), (x + 4, y - 2)], 0.6).ramp(f'lg{i}', 'y', 'y', 'y')
    for i, (x, y) in enumerate(pts): s.circ(f's{i}', x, y, 2.8).ramp(f's{i}', 'r', 'R', 'c')
    s.stroke('ant', [(6, 5), (3, 1)], 0.6).stroke('ant', [(7, 5), (10, 1)], 0.6).ramp('ant', 'r', 'r', 'r')
    s.render()
    s.put('k', [(5, 6), (7, 6)])
    return s.outline()

@bug
def bug_wasp():
    s = Sprite()
    # Slim and sharp: narrow wings, a pinched waist, a pointed yellow-and-black abdomen, no fuzz
    s.ell('wing', 13, 10, 5.5, 1.8, 30).ell('wing', 17, 9, 5.5, 1.8, 50).ramp('wing', 'Q', 'e', 'e')
    s.circ('head', 5, 12, 2.6).ell('th', 10, 13, 3, 2.4).stroke('waist', [(12.5, 14), (15, 15.5)], 0.6)
    s.poly('abd', [(15, 15), (19, 12.5), (25, 15), (30, 21), (24, 20), (18, 19)])
    s.ramp('head', 'y', 'Y', 'Y').ramp('th', 'k', 'K', 'n').ramp('waist', 'k', 'k', 'k').ramp('abd', 'y', 'Y', 'S').render()
    for x0 in (18, 22, 26): s.on('abd', 'k', [(x, y) for x, y in s.where('abd') if x0 <= x <= x0 + 1])
    s.stroke('leg', [(10, 15), (8, 20)], 0.5).stroke('leg', [(11, 15), (12, 21)], 0.5).ramp('leg', 'k', 'k', 'n').render()
    s.put('k', [(4, 11)])
    return s.outline()

@bug
def bug_mantis():
    s = Sprite()
    # Thick green body, big raised folded forelegs, a triangle head
    s.stroke('body', [(10, 29), (14, 20), (16, 11)], 2.6, 2.0)
    s.stroke('arm', [(16, 12), (9, 8), (8, 3), (12, 6)], 1.9, 1.4).stroke('arm', [(17, 12), (23, 8), (24, 3), (20, 6)], 1.9, 1.4)
    s.stroke('leg', [(13, 22), (6, 27)], 0.9).stroke('leg', [(13, 22), (21, 28)], 0.9).stroke('leg', [(12, 25), (16, 31)], 0.9)
    s.poly('head', [(12, 8), (20, 8), (16, 13)])
    s.ell('wing', 12, 23, 3.4, 7, 22)
    s.ramp('body', 'G', 'l', 'L').ramp('arm', 'G', 'l', 'L').ramp('leg', 'G', 'G', 'l').ramp('head', 'G', 'l', 'L').ramp('wing', 'g', 'G', 'l').render()
    s.put('Y', [(13, 9), (19, 9)])
    return s.outline()

@bug
def bug_scarab():
    s = beetle(('p', 'P', 'a'), ('t', 'T', 'a'), legr=('t', 't', 'T'))
    return s.outline()

@bug
def bug_longhorn():
    s = Sprite()
    # A slim beetle with very long antennae sweeping back past its tail
    s.stroke('ant', [(14, 7), (8, 4), (4, 12), (3, 24), (5, 31)], 0.7).stroke('ant', [(18, 7), (24, 4), (28, 12), (29, 24), (27, 31)], 0.7)
    legs(s, cy=19, spread=7, w=0.7)
    s.ell('shell', 16, 20, 5.5, 9).ell('thorax', 16, 10, 3.6, 2.8).circ('head', 16, 7, 2.4)
    s.ramp('ant', 'N', 'N', 'Q').ramp('shell', 'K', 'n', 'N').ramp('thorax', 'K', 'n', 'N').ramp('head', 'K', 'n', 'N').render()
    s.on('ant', 'K', [(x, y) for x, y in s.where('ant') if (x + y) % 4 == 0])
    s.on('shell', 'k', [(16, y) for y in range(12, 29)])
    s.on('shell', 'Q', [(13, 15), (19, 18), (13, 23), (18, 25)])
    return s.outline()

@bug
def bug_tarantula():
    s = Sprite()
    for i, a in enumerate((-55, -20, 15, 50)):
        for sgn in (-1, 1):
            r = math.radians(a)
            s.stroke(f'l{i}{sgn}', [(16, 15), (16 + sgn * 9 * math.cos(r), 15 + 9 * math.sin(r) - 4), (16 + sgn * 14.5 * math.cos(r), 15 + 13 * math.sin(r) + 3)], 1.5, 1.1)
            s.ramp(f'l{i}{sgn}', 'K', 'n', 'n')
    s.circ('ceph', 16, 12, 4.8).ell('abd', 16, 22, 7.5, 7)
    s.ramp('ceph', 'K', 'n', 'N').ramp('abd', 'K', 'n', 'N').render()
    s.on('abd', 'c', [(x, y) for x, y in s.where('abd') if (x + y) % 4 == 0 and y > 22])
    s.put('R', [(15, 10), (17, 10)])
    return s.outline()

@bug
def bug_stagbeetle():
    s = beetle(('w', 'W', 's'), ('k', 'K', 'n'), cy=21, rx=8, ry=8.5, antenna=False)
    s.stroke('jaw', [(13, 10), (9, 6), (11, 1)], 1.6, 1.0).stroke('jaw', [(19, 10), (23, 6), (21, 1)], 1.6, 1.0).ramp('jaw', 'w', 'W', 's')
    s.render()
    s.put('W', [(10, 5), (22, 5)])
    return s.outline()

@bug
def bug_goldscarab():
    s = beetle(('y', 'Y', 'S'), ('y', 'Y', 'S'), legr=('y', 'y', 'Y'))
    s.outline()
    s.put('e', [(4, 26), (28, 8), (27, 9), (29, 9)])
    return s

@bug
def bug_hercules():
    s = beetle(('y', 's', 'S'), ('k', 'K', 'n'), cy=21, rx=8.5, ry=8.5, antenna=False)
    s.stroke('horn', [(16, 9), (16, 4), (19, 0.5)], 1.6, 1.0).stroke('horn', [(16, 13), (13, 5), (11, 3)], 1.2, 0.8).ramp('horn', 'k', 'K', 'n')
    s.render()
    s.on('shell', 'w', [(x, y) for x, y in s.where('shell') if (x * 5 + y * 3) % 11 == 0])
    return s.outline()

@bug
def bug_moonbug():
    s = beetle(('p', 'q', 'Q'), ('p', 'P', 'q'), legr=('p', 'p', 'P'))
    s.on('shell', 'e', [(13, 19), (19, 19), (14, 23), (18, 23)])
    s.on('shell', 'Y', [(15, 15), (17, 15)])
    s.outline()
    s.put('Q', [(3, 4), (28, 25), (4, 28), (29, 3)])
    return s

if __name__ == '__main__':
    for name, fn in B.items(): fn().save('items', name)
    print('ok', len(B))
