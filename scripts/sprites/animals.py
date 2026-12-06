"""The 29 hunting animals (content/hunting.ts) plus Earthworm and Bottle Cap, drawn with px.py.
Mammals are front-facing trophy heads (they read best at 22 px); birds, the python and the scorpion are
whole. Run: python3 scripts/sprites/animals.py"""
import math, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from px import Sprite

A = {}
def animal(fn): A[fn.__name__] = fn; return fn

def head(ramp, ears='point', muzzle=None, cy=17, rx=10, ry=9, ear_ramp=None, eyes=(12, 20), eye_y=16, nose='k', eye_col='k'):
    """A front-facing head. Returns the sprite before outline (add stripes/horns, then outline)."""
    s = Sprite()
    er = ear_ramp or ramp
    if ears == 'point':
        s.poly('ear', [(6, cy - 3), (8, cy - 14), (14, cy - 7)]).poly('ear', [(26, cy - 3), (24, cy - 14), (18, cy - 7)])
    elif ears == 'round':
        s.circ('ear', 8, cy - 8, 3.6).circ('ear', 24, cy - 8, 3.6)
    elif ears == 'long':
        s.ell('ear', 12, cy - 12, 2.6, 8, -8).ell('ear', 20, cy - 12, 2.6, 8, 8)
    elif ears == 'small':
        s.ell('ear', 7, cy - 5, 3, 2.2, -30).ell('ear', 25, cy - 5, 3, 2.2, 30)
    s.ell('head', 16, cy, rx, ry)
    if muzzle: s.ell('muzzle', 16, cy + ry * 0.45, rx * 0.5, ry * 0.42).ramp('muzzle', *muzzle)
    s.ramp('ear', *er).ramp('head', *ramp).render()
    for ex in eyes:
        s.put(eye_col, [(ex, eye_y), (ex, eye_y + 1)])
        s.put('e', [(ex, eye_y - 1)]) if eye_col == 'k' else None
    s.put(nose, [(15, int(cy + ry * 0.3)), (16, int(cy + ry * 0.3)), (17, int(cy + ry * 0.3))])
    return s

def ears_inner(s, ch, pts): s.on('ear', ch, pts)

def canine(ramp, cheek, ear_in, eye_col='k', snout_len=1.0):
    """Fox and wolf: wide cheeks narrowing to a pointed muzzle, tall pointed ears."""
    s = Sprite()
    s.poly('ear', [(5, 13), (7, 2), (13, 8)]).poly('ear', [(27, 13), (25, 2), (19, 8)])
    s.poly('head', [(4, 12), (10, 7), (22, 7), (28, 12), (26, 18), (16, 26 + 3 * snout_len), (6, 18)])
    s.poly('cheek', [(6, 17), (12, 18), (16, 26 + 3 * snout_len), (20, 18), (26, 17), (16, 30)])
    s.ramp('ear', *ramp).ramp('head', *ramp).ramp('cheek', *cheek).render()
    s.on('ear', ear_in, [(8, 6), (8, 7), (9, 8), (24, 6), (24, 7), (23, 8)])
    s.put(eye_col, [(11, 14), (21, 14)]); s.put('k', [(11, 15), (21, 15)])
    y = int(25 + 3 * snout_len)
    s.put('k', [(15, y), (16, y), (17, y), (16, y + 1)])
    return s

@animal
def hunt_rabbit():
    s = head(('W', 's', 'S'), 'long', muzzle=('S', 'S', 'e'), cy=20, rx=8.5, ry=7.5, eye_y=19, eyes=(12, 20))
    ears_inner(s, 'c', [(12, y) for y in range(6, 14)] + [(20, y) for y in range(6, 14)])
    return s.outline()

@animal
def hunt_hare():
    s = head(('N', 'Q', 'e'), 'long', muzzle=('Q', 'e', 'e'), cy=20, rx=8.5, ry=7.5, eye_y=19)
    s.on('ear', 'k', [(12, 4), (12, 5), (20, 4), (20, 5)])
    return s.outline()

@animal
def hunt_squirrel():
    s = Sprite()
    s.stroke('tail', [(20, 28), (27, 22), (27, 12), (22, 6), (18, 9)], 4.2, 3.0)
    s.ell('body', 13, 21, 6, 7.5).circ('head', 11, 12, 5).ell('ear', 9, 7, 1.6, 2.6).ell('ear', 13.5, 7, 1.6, 2.6)
    s.ell('acorn', 8, 20, 2.6, 3).ramp('acorn', 'w', 'W', 's')
    s.ramp('tail', 'R', 'c', 's').ramp('body', 'R', 'c', 's').ramp('head', 'R', 'c', 's').ramp('ear', 'R', 'c', 'c').render()
    s.on('body', 'S', [(x, y) for x, y in s.where('body') if x < 13 and y > 18])
    s.put('k', [(9, 11), (7, 13)]); s.put('e', [(9, 10)])
    return s.outline()

@animal
def hunt_pheasant():
    s = Sprite()
    s.stroke('tail', [(20, 19), (26, 14), (31, 9)], 2.2, 0.8)
    s.ell('body', 15, 20, 8, 5.5, -10).ell('head', 8, 12, 3.6, 3.4).stroke('neck', [(9, 14), (11, 18)], 2.2)
    s.stroke('leg', [(14, 25), (13, 29)], 0.7).stroke('leg', [(17, 25), (18, 29)], 0.7)
    s.ramp('tail', 'w', 'W', 's').ramp('body', 'w', 'W', 's').ramp('head', 'g', 'G', 'l').ramp('neck', 'g', 'G', 'l').ramp('leg', 'n', 'n', 'n').render()
    s.on('neck', 'e', [(10, 16), (11, 16), (9, 16)])
    s.on('head', 'R', [(8, 11), (9, 12), (8, 12)])
    s.on('body', 'k', [(x, y) for x, y in s.where('body') if (x * 3 + y * 5) % 7 == 0])
    s.put('y', [(4, 12), (5, 12)])
    return s.outline()

@animal
def hunt_duck():
    s = Sprite()
    s.ell('body', 17, 20, 10, 6).ell('tail', 27, 17, 3, 2, -30)
    s.circ('head', 9, 11, 4.6).stroke('neck', [(10, 14), (12, 18)], 2.6)
    s.ell('bill', 3.5, 12, 3, 1.4).ell('wing', 18, 19, 6, 3, -10)
    s.ramp('body', 'n', 'N', 'Q').ramp('tail', 'k', 'K', 'n').ramp('head', 'g', 'G', 'l').ramp('neck', 'W', 'W', 's')
    s.ramp('bill', 'y', 'Y', 'Y').ramp('wing', 'n', 'W', 's').render()
    s.on('neck', 'e', [(x, 15) for x in range(8, 14)])
    s.on('wing', 'P', [(20, 20), (21, 20), (22, 20)])
    s.put('k', [(8, 10)])
    return s.outline()

@animal
def hunt_fox(): return canine(('R', 'c', 'c'), ('S', 'S', 'e'), 'k').outline()

@animal
def hunt_arcticfox(): return canine(('N', 'Q', 'e'), ('Q', 'e', 'e'), 'N').outline()

@animal
def hunt_turkey():
    s = Sprite()
    for i in range(7):
        a = math.radians(200 + i * 23)
        s.ell(f'f{i}', 16 + 10 * math.cos(a), 17 + 10 * math.sin(a), 5.5, 2.2, math.degrees(a)).ramp(f'f{i}', 'w', 'W', 's')
    s.ell('body', 16, 21, 7, 6.5).ramp('body', 'w', 'w', 'W')
    s.stroke('neck', [(16, 18), (16, 11)], 1.8).circ('head', 16, 9, 2.8).ramp('neck', 'c', 'c', 'S').ramp('head', 'c', 'c', 'S')
    s.render()
    for i in range(7):
        s.on(f'f{i}', 'S', [(x, y) for x, y in s.where(f'f{i}') if math.dist((x, y), (16, 17)) > 13])
    s.put('R', [(15, 11), (15, 12), (15, 13)]); s.put('k', [(15, 8), (17, 8)]); s.put('Y', [(16, 10)])
    s.stroke('leg', [(14, 27), (13, 30)], 0.7).stroke('leg', [(18, 27), (19, 30)], 0.7).ramp('leg', 'y', 'y', 'y')
    s.render()
    return s.outline()

def antlers(s, tag, ramp, big=False):
    w = 1.2 if not big else 1.6
    for sgn in (-1, 1):
        x0 = 16 + sgn * 5
        s.stroke(tag, [(x0, 10), (16 + sgn * 9, 5), (16 + sgn * 13, 1)], w, 0.9)
        s.stroke(tag, [(16 + sgn * 8, 6), (16 + sgn * 7, 1)], 0.9)
        s.stroke(tag, [(16 + sgn * 11, 3), (16 + sgn * 14, 5)], 0.8)
    s.ramp(tag, *ramp)

@animal
def hunt_deer():
    s = Sprite()
    antlers(s, 'ant', ('w', 'W', 's'))
    s.ell('ear', 7, 14, 3.2, 1.6, -25).ell('ear', 25, 14, 3.2, 1.6, 25)
    s.ell('head', 16, 17, 7, 7).ell('snout', 16, 24, 4.2, 4.2)
    s.ramp('ear', 'W', 's', 's').ramp('head', 'W', 's', 'S').ramp('snout', 's', 'S', 'S').render()
    s.put('k', [(12, 16), (20, 16), (12, 17), (20, 17), (15, 26), (16, 26), (17, 26)]); s.put('e', [(12, 15), (20, 15)])
    return s.outline()

@animal
def hunt_stag():
    s = Sprite()
    antlers(s, 'ant', ('y', 'Y', 'S'), True)
    s.ell('ear', 7, 14, 3.2, 1.6, -25).ell('ear', 25, 14, 3.2, 1.6, 25)
    s.ell('head', 16, 17, 7, 7).ell('snout', 16, 24, 4.2, 4.2)
    s.ramp('ear', 'N', 'Q', 'e').ramp('head', 'N', 'Q', 'e').ramp('snout', 'Q', 'e', 'e').render()
    s.put('k', [(12, 16), (20, 16), (12, 17), (20, 17), (15, 26), (16, 26), (17, 26)])
    s.outline()
    s.put('Y', [(3, 22), (29, 21), (28, 28)])
    return s

@animal
def hunt_moose():
    s = Sprite()
    # Wide flat palmate antlers spreading sideways, short points along the outer edge; long face, big droopy nose
    for sgn in (-1, 1):
        s.ell('ant', 16 + sgn * 10, 7, 6.5, 2.8, sgn * -12)
        for k in range(4): s.circ('ant', 16 + sgn * (6.5 + k * 2.6), 3.6 - (k % 2) * 0.6, 1.0)
        s.circ('ant', 16 + sgn * 15.5, 8.5, 1.1)
    s.ell('ear', 7, 13, 2.8, 1.4, -20).ell('ear', 25, 13, 2.8, 1.4, 20)
    s.poly('head', [(10, 10), (22, 10), (21, 20), (11, 20)])
    s.ell('nose', 16, 23.5, 6.5, 5)
    s.poly('bell', [(14, 28), (18, 28), (16, 31.5)])
    s.ramp('ant', 'W', 's', 'S').ramp('ear', 'w', 'W', 'W').ramp('head', 'w', 'W', 's').ramp('nose', 'w', 'W', 'W').ramp('bell', 'w', 'w', 'W').render()
    s.put('k', [(12, 14), (20, 14)]); s.put('e', [(12, 13), (20, 13)])
    s.put('k', [(13, 25), (14, 25), (18, 25), (19, 25)])
    return s.outline()

@animal
def hunt_boar():
    s = Sprite()
    # Bristly dark head, small swept-back ears, a big flat pig snout that dominates, tusks curving up
    s.poly('ear', [(5, 12), (6, 4), (11, 9)]).poly('ear', [(27, 12), (26, 4), (21, 9)])
    s.ell('head', 16, 14, 11, 9.5)
    s.ell('snout', 16, 22.5, 7, 5.5)
    s.ramp('ear', 'w', 'w', 'W').ramp('head', 'w', 'W', 'W').ramp('snout', 'R', 'c', 'S').render()
    s.on('head', 'k', [(x, y) for x, y in s.where('head') if (x * 7 + y * 3) % 5 == 0 and y < 15])   # bristles
    s.on('snout', 'S', [(x, y) for x, y in s.where('snout') if y < 21 and abs(x - 16) < 5])
    s.put('k', [(13, 23), (13, 24), (19, 23), (19, 24)])                     # nostrils
    s.put('k', [(11, 14), (21, 14)]); s.put('R', [(11, 13), (21, 13)])      # small eyes
    s.outline()
    for x in range(8, 25, 3): s.put('k', [(x, 4 + (x % 2))])                 # spiky mane
    s.put('e', [(8, 23), (7, 22), (7, 21), (6, 20), (24, 23), (25, 22), (25, 21), (26, 20)])   # tusks curving up
    return s

@animal
def hunt_wolf():
    s = canine(('n', 'N', 'Q'), ('N', 'Q', 'e'), 'K', 'Y', 0.6)
    return s.outline()

@animal
def hunt_bear():
    s = head(('w', 'W', 's'), 'round', muzzle=('W', 's', 'S'), rx=11, ry=9.5)
    ears_inner(s, 's', [(8, 9), (24, 9)])
    return s.outline()

@animal
def hunt_blackbear():
    s = head(('K', 'n', 'N'), 'round', muzzle=('W', 's', 's'), rx=11, ry=9.5)
    ears_inner(s, 'N', [(8, 9), (24, 9)])
    s.put('e', [(12, 15), (20, 15)])
    return s.outline()

@animal
def hunt_polarbear():
    s = head(('N', 'Q', 'e'), 'round', muzzle=('Q', 'e', 'e'), rx=11, ry=9.5)
    return s.outline()

@animal
def hunt_badger():
    s = head(('K', 'n', 'N'), 'small', muzzle=None, rx=10, ry=9)
    s.on('head', 'e', [(x, y) for x, y in s.where('head') if abs(x - 16) < 2])
    s.on('head', 'e', [(x, y) for x, y in s.where('head') if 5 < abs(x - 16) < 8 and y < 20])
    s.put('k', [(12, 16), (20, 16), (12, 17), (20, 17)])
    return s.outline()

@animal
def hunt_owl():
    s = Sprite()
    s.ell('body', 16, 19, 10, 11).poly('tuft', [(7, 12), (8, 4), (13, 9)]).poly('tuft', [(25, 12), (24, 4), (19, 9)])
    s.circ('face', 11.5, 14, 4.6).circ('face', 20.5, 14, 4.6)
    s.ramp('body', 'w', 'W', 's').ramp('tuft', 'w', 'W', 'W').ramp('face', 's', 'S', 'S').render()
    for cx in (11.5, 20.5):
        s.put('Y', [(int(cx) - 1, 13), (int(cx), 13), (int(cx) - 1, 14), (int(cx), 14), (int(cx) + 1, 14), (int(cx) - 1, 15), (int(cx), 15)])
        s.put('k', [(int(cx), 14)])
    s.put('y', [(16, 17), (16, 18)])
    s.on('body', 'S', [(x, y) for x, y in s.where('body') if y > 20 and (x + y) % 3 == 0 and abs(x - 16) < 6])
    s.put('y', [(12, 30), (13, 30), (19, 30), (20, 30)])
    return s.outline()

@animal
def hunt_lynx():
    s = head(('W', 's', 'S'), 'point', muzzle=('S', 'e', 'e'), rx=10.5, ry=9, eye_col='G')
    s.put('k', [(12, 17), (20, 17)])
    s.outline()
    s.put('k', [(8, 2), (8, 1), (24, 2), (24, 1)])   # ear tufts
    s.on('head', 'w', [(6, 20), (7, 21), (25, 20), (24, 21)])
    return s

@animal
def hunt_ram():
    s = Sprite()
    for sgn in (-1, 1):   # curled horns
        s.stroke('horn', [(16 + sgn * 4, 9), (16 + sgn * 11, 6), (16 + sgn * 13, 13), (16 + sgn * 9, 16)], 2.6, 1.6)
    s.ell('head', 16, 17, 6.5, 7.5).ell('snout', 16, 24, 4.6, 4.2)
    s.ramp('horn', 'w', 'W', 's').ramp('head', 's', 'S', 'S').ramp('snout', 's', 'S', 'e').render()
    s.on('horn', 'w', [(x, y) for x, y in s.where('horn') if (x + y) % 3 == 0])
    s.put('k', [(13, 17), (19, 17), (15, 25), (17, 25)]); s.put('Y', [(13, 16), (19, 16)])
    return s.outline()

@animal
def hunt_toucan():
    s = Sprite()
    s.ell('body', 19, 19, 7, 9, 15).stroke('tail', [(21, 26), (24, 31)], 2)
    s.circ('headw', 15, 11, 4.4)
    s.poly('beak', [(12, 9), (1, 12), (3, 16), (13, 14)])
    s.ramp('body', 'k', 'K', 'n').ramp('tail', 'k', 'K', 'n').ramp('headw', 'K', 'K', 'n').ramp('beak', 'R', 'c', 'Y').render()
    s.on('body', 'S', [(x, y) for x, y in s.where('body') if x < 18 and y < 18])
    s.on('beak', 'Y', [(x, y) for x, y in s.where('beak') if y < 12])
    s.put('a', [(15, 10), (16, 10)]); s.put('k', [(16, 11)])
    s.outline()
    return s

@animal
def hunt_python():
    s = Sprite()
    s.stroke('body', [(26, 26), (22, 29), (11, 28), (5, 23), (8, 17), (19, 17), (24, 12), (20, 6), (12, 6)], 2.8, 2.2)
    s.ell('head', 9, 7, 4, 3, -10)
    s.ramp('body', 'G', 'l', 'L').ramp('head', 'G', 'l', 'L').render()
    s.on('body', 'y', [(x, y) for x, y in s.where('body') if (x + y) % 5 == 0])
    s.on('body', 'g', [(x, y) for x, y in s.where('body') if (x + y) % 5 == 1])
    s.put('k', [(8, 6)])
    s.outline()
    s.put('R', [(4, 8), (3, 9), (3, 7)])
    return s

@animal
def hunt_tiger():
    s = head(('R', 'c', 'c'), 'round', muzzle=('S', 'e', 'e'), rx=11, ry=9.5, eye_col='Y')
    s.put('k', [(12, 17), (20, 17)])
    s.on('head', 'k', [(15, 9), (16, 9), (17, 9), (16, 10), (14, 11), (18, 11)])        # forehead mark
    for y0, sgn in ((14, 1), (17, 1), (20, 1)):                                          # cheek stripes
        s.on('head', 'k', [(6, y0), (7, y0), (8, y0 + 1), (26, y0), (25, y0), (24, y0 + 1)])
    s.on('head', 'e', [(x, y) for x, y in s.where('head') if y > 21 and abs(x - 16) < 8])
    return s.outline()

@animal
def hunt_gorilla():
    s = Sprite()
    # Black head with a crest, a heavy brow ridge, a dark face, a flat wide nose
    s.ell('head', 16, 15, 10.5, 11).poly('head', [(11, 6), (16, 1), (21, 6)])
    s.circ('ear', 5.5, 16, 2.4).circ('ear', 26.5, 16, 2.4)
    s.ell('face', 16, 19, 7.5, 7.5)
    s.ell('brow', 16, 13, 8.5, 2.2)
    s.ramp('head', 'k', 'K', 'n').ramp('ear', 'k', 'K', 'K').ramp('face', 'K', 'n', 'n').ramp('brow', 'k', 'K', 'N').render()
    s.put('W', [(12, 16), (20, 16)]); s.put('k', [(13, 16), (19, 16)])                 # deep-set eyes
    s.put('k', [(13, 20), (14, 20), (18, 20), (19, 20)]); s.on('face', 'N', [(14, 19), (15, 19), (16, 19), (17, 19), (18, 19)])  # wide flat nose
    s.put('k', [(12, 24), (13, 25), (14, 25), (15, 25), (16, 25), (17, 25), (18, 25), (19, 25), (20, 24)])
    return s.outline()

@animal
def hunt_vulture():
    s = Sprite()
    s.ell('wing', 8, 19, 6, 10, 15).ell('wing', 24, 19, 6, 10, -15)
    s.ell('body', 16, 21, 7, 9).ell('ruff', 16, 13, 6, 2.6)
    s.stroke('neck', [(16, 12), (16, 7)], 1.8).circ('head', 16, 6, 3).poly('beak', [(14, 7), (18, 7), (16, 11)])
    s.ramp('wing', 'k', 'K', 'n').ramp('body', 'K', 'n', 'N').ramp('ruff', 'Q', 'e', 'e').ramp('neck', 'c', 'c', 'S').ramp('head', 'c', 'c', 'S').ramp('beak', 'N', 'N', 'Q').render()
    s.put('k', [(14, 5), (18, 5)])
    return s.outline()

@animal
def hunt_scorpion():
    s = Sprite()
    s.stroke('tail', [(16, 22), (16, 28), (22, 29), (26, 24), (26, 16), (22, 13)], 2.2, 1.4)
    for sgn in (-1, 1):
        for k in range(3): s.stroke(f'leg{k}{sgn}', [(16 + sgn * 4, 14 + k * 3), (16 + sgn * 9, 12 + k * 4), (16 + sgn * 11, 15 + k * 4)], 0.8); s.ramp(f'leg{k}{sgn}', 'w', 'w', 'W')
        s.stroke('arm', [(16 + sgn * 3, 9), (16 + sgn * 8, 6)], 1.2).ell('claw', 16 + sgn * 9, 3.5, 3.2, 2.2, sgn * 20)
    s.ell('body', 16, 15, 4.6, 8)
    s.ramp('tail', 'w', 'W', 's').ramp('arm', 'w', 'W', 'W').ramp('claw', 'w', 'W', 's').ramp('body', 'w', 'W', 's').render()
    s.on('body', 'w', [(x, y) for x, y in s.where('body') if y % 3 == 0])
    s.outline()
    s.put('R', [(21, 12), (20, 11)])   # the stinger
    return s

@animal
def hunt_bison():
    s = Sprite()
    s.ell('mane', 16, 13, 13, 9)
    for sgn in (-1, 1): s.stroke('horn', [(16 + sgn * 8, 9), (16 + sgn * 13, 7), (16 + sgn * 13, 3)], 1.6, 0.8)
    s.ell('head', 16, 18, 7, 8).ell('snout', 16, 25, 5, 4)
    s.ramp('mane', 'w', 'W', 's').ramp('horn', 'N', 'Q', 'e').ramp('head', 'k', 'K', 'n').ramp('snout', 'K', 'n', 'n').render()
    s.on('mane', 'w', [(x, y) for x, y in s.where('mane') if (x * 3 + y) % 4 == 0])
    s.put('k', [(13, 17), (19, 17), (14, 26), (18, 26)]); s.put('Y', [(13, 16), (19, 16)])
    return s.outline()

def bird_spread(s, body, wing, head_r, wing_pts):
    for i, (x, y, a) in enumerate(wing_pts):
        s.ell(f'w{i}', x, y, 6.5, 2.4, a).ramp(f'w{i}', *wing)
        s.ell(f'v{i}', 32 - x, y, 6.5, 2.4, -a).ramp(f'v{i}', *wing)
    s.ell('body', 16, 18, 5, 8).circ('head', 16, 8, head_r)
    s.ramp('body', *body).ramp('head', *body)

@animal
def hunt_phoenix():
    s = Sprite()
    # Rising: wings swept up like flames, three long flame streamers for a tail, a crest
    for sgn in (-1, 1):
        s.poly('wing', [(16 + sgn * 3, 16), (16 + sgn * 7, 9), (16 + sgn * 13, 3), (16 + sgn * 15, 6), (16 + sgn * 12, 9), (16 + sgn * 15, 11),
                        (16 + sgn * 11, 14), (16 + sgn * 12, 17), (16 + sgn * 6, 19)])
    s.stroke('tail', [(16, 22), (12, 26), (8, 31)], 1.8, 0.8).stroke('tail', [(16, 22), (20, 26), (24, 31)], 1.8, 0.8).stroke('tail', [(16, 22), (16, 31)], 1.8, 0.8)
    s.ell('body', 16, 17, 4, 6.5).circ('head', 16, 9.5, 3.2)
    s.ramp('wing', 'R', 'c', 'Y').ramp('tail', 'R', 'c', 'Y').ramp('body', 'R', 'c', 'Y').ramp('head', 'c', 'Y', 'S').render()
    for sgn in (-1, 1):
        s.on('wing', 'Y', [(16 + sgn * d, y) for d, y in ((10, 6), (11, 5), (12, 10), (9, 13))])
    s.put('k', [(15, 9), (17, 9)]); s.put('y', [(16, 11)])
    s.outline()
    s.put('Y', [(16, 3), (15, 4), (17, 4), (16, 2)])
    return s

@animal
def hunt_thunderbird():
    s = Sprite()
    # Wings raised in a V with stepped feather tips, a fan tail, a hooked beak and lightning
    for sgn in (-1, 1):
        s.poly('wing', [(16 + sgn * 3, 17), (16 + sgn * 6, 10), (16 + sgn * 11, 4), (16 + sgn * 15.5, 1.5), (16 + sgn * 15, 6), (16 + sgn * 15.5, 9),
                        (16 + sgn * 13, 11), (16 + sgn * 14, 14), (16 + sgn * 11, 16), (16 + sgn * 11, 19), (16 + sgn * 7, 20), (16 + sgn * 4, 21)])
    s.poly('tail', [(13, 25), (19, 25), (23, 31), (9, 31)])
    s.ell('body', 16, 19, 5, 7).circ('head', 16, 11, 3.8).poly('beak', [(14.5, 13), (17.5, 13), (16, 16)])
    s.ramp('wing', 'p', 'P', 'q').ramp('tail', 'p', 'P', 'q').ramp('body', 'p', 'P', 'q').ramp('head', 'P', 'q', 'Q').ramp('beak', 'y', 'Y', 'Y').render()
    for sgn in (-1, 1):
        s.on('wing', 'Q', [(16 + sgn * d, y) for d, y in ((9, 7), (10, 6), (12, 9), (13, 8), (10, 14), (11, 13))])
    s.on('tail', 'q', [(x, 28) for x in range(11, 22, 2)])
    s.on('body', 'Y', [(16, 17), (15, 18), (16, 19), (17, 20), (16, 21), (15, 22)])
    s.put('Y', [(14, 11), (18, 11)])
    s.outline()
    s.put('Y', [(1, 13), (2, 14), (1, 15), (2, 16), (30, 13), (29, 14), (30, 15), (29, 16)])
    return s

@animal
def dig_worm():
    s = Sprite()
    s.stroke('w', [(4, 22), (9, 17), (14, 21), (19, 16), (24, 20), (28, 15)], 2.4, 1.8)
    s.ramp('w', 'R', 'c', 'S').render()
    s.on('w', 'R', [(x, y) for x, y in s.where('w') if x % 4 == 0])
    s.put('k', [(27, 14)])
    return s.outline()

@animal
def dig_cap():
    s = Sprite()
    # Top-down: 21 crimp teeth all round, a flat face, a ring, a little star logo
    for i in range(21):
        a = math.radians(i * 360 / 21)
        s.circ('rim', 16 + 12.2 * math.cos(a), 16 + 12.2 * math.sin(a), 1.7)
    s.circ('rim', 16, 16, 12).circ('face', 16, 16, 9)
    s.ramp('rim', 'r', 'R', 'c').ramp('face', 'R', 'c', 'S').render()
    for i in range(21):
        a = math.radians(i * 360 / 21 + 8.5)
        s.on('rim', 'r', [(int(16 + 11 * math.cos(a)), int(16 + 11 * math.sin(a)))])
    s.on('face', 'r', [(x, y) for x, y in s.where('face') if 7.6 < math.dist((x + .5, y + .5), (16, 16)) <= 9])
    s.on('face', 'Y', [(16, 12), (15, 14), (16, 14), (17, 14), (13, 15), (14, 15), (15, 15), (16, 15), (17, 15), (18, 15), (19, 15), (15, 16), (16, 16), (17, 16), (14, 17), (15, 18), (17, 18), (18, 17)])
    s.on('face', 'e', [(11, 11), (12, 10)])
    return s.outline()

def dig_cap():
    s = Sprite()
    # Tilted bottle cap: crimped skirt with folds, flat top, a little logo
    s.ell('skirt', 16, 18, 13, 9, -12)
    s.ell('top', 15.5, 15.5, 11, 6.5, -12)
    s.ramp('skirt', 'r', 'R', 'R').ramp('top', 'R', 'c', 'S').render()
    for x, y in s.where('skirt'):
        if s.own[y][x] == 'skirt' and x % 3 == 0: s.g[y][x] = 'r'            # crimp folds
    s.on('top', 'e', [(9, 13), (10, 12), (11, 12)])
    s.on('top', 'Y', [(14, 15), (15, 15), (16, 15), (17, 15), (15, 16), (16, 16)])
    s.outline()
    for x, y in s.where('skirt'):                                             # crinkled edge: notches
        if x % 3 == 1 and y + 1 < 32 and s.g[y + 1][x] == 'k': s.g[y + 1][x] = '.'
    return s

if __name__ == '__main__':
    for name, fn in A.items():
        fn().save('items', name)
    print('ok', len(A))
