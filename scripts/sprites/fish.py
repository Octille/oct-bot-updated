"""The 36 fish (content/fishing.ts), drawn with px.py. Run: python3 scripts/sprites/fish.py"""
import math, os, shutil, sys
sys.path.insert(0, os.path.dirname(__file__))
from px import Sprite, ROOT

F = {}
def fish(fn): F[fn.__name__] = fn; return fn

def side(body=(14, 16, 11, 5.5), ramp=('n', 'N', 'e'), back=None, belly=None, tail='fork', fins=('n', 'N', 'N'),
         dorsal=1.0, eye=(5, 14), mouth=True, ang=0, dorsal_at=0.0, spiky=False, finlets=False, snout=0, anal=False):
    """A side-view fish facing left. Options give each species its own silhouette (the book shows it as a
    silhouette until found). Returns the sprite before outline (add details, then outline)."""
    cx, cy, rx, ry = body
    s = Sprite()
    tx = cx + rx - 1
    if tail == 'fork':
        s.poly('fin', [(tx - 1, cy - 1), (tx + 8, cy - ry - 2.5), (tx + 5.5, cy), (tx + 8, cy + ry + 2.5), (tx - 1, cy + 1)])
    elif tail == 'crescent':
        s.poly('fin', [(tx - 1, cy - 1), (tx + 5, cy - ry - 5), (tx + 6.5, cy - ry - 4.5), (tx + 3.5, cy), (tx + 6.5, cy + ry + 4.5), (tx + 5, cy + ry + 5), (tx - 1, cy + 1)])
    elif tail == 'round':
        s.ell('fin', tx + 3.5, cy, 4.2, ry * 0.9)
    elif tail == 'square':
        s.poly('fin', [(tx - 1, cy - 1.5), (tx + 6.5, cy - ry - 1), (tx + 6.5, cy + ry + 1), (tx - 1, cy + 1.5)])
    elif tail == 'hetero':   # shark-like: a long upper lobe
        s.poly('fin', [(tx - 1, cy - 1), (tx + 8, cy - ry - 6), (tx + 5, cy), (tx + 4, cy + ry + 1.5), (tx - 1, cy + 1)])
    if dorsal:
        d0 = cx - rx * 0.45 + dorsal_at * rx
        if spiky:
            for k in range(4):
                x0 = d0 + k * 2.4
                s.poly('fin', [(x0, cy - ry + 1), (x0 + 1.2, cy - ry - 3.5 * dorsal), (x0 + 2.4, cy - ry + 1)])
        else:
            s.poly('fin', [(d0, cy - ry + 1), (d0 + rx * 0.35, cy - ry - 4 * dorsal), (d0 + rx * 0.8, cy - ry + 0.5)])
    if finlets:
        for k in range(3):
            x0 = cx + rx * 0.45 + k * 2.2
            s.poly('fin', [(x0, cy - ry + 1.5), (x0 + 1, cy - ry - 0.8), (x0 + 1.8, cy - ry + 1.5)])
            s.poly('fin', [(x0, cy + ry - 1.5), (x0 + 1, cy + ry + 0.8), (x0 + 1.8, cy + ry - 1.5)])
    if anal: s.poly('fin', [(cx - 1, cy + ry - 1), (cx + rx * 0.8, cy + ry - 1), (cx + rx * 0.6, cy + ry + 2.5), (cx, cy + ry + 2)])
    s.poly('fin', [(cx - 2, cy + ry - 1), (cx + 1, cy + ry + 3), (cx + 3.5, cy + ry - 1)])
    s.ell('body', cx, cy, rx, ry, ang)
    if snout: s.poly('body', [(cx - rx + 2, cy - 2), (cx - rx - snout, cy - 0.5), (cx - rx - snout, cy + 1), (cx - rx + 2, cy + 2)])
    s.ramp('fin', *fins).ramp('body', *ramp).render()
    pts = s.where('body')
    if back or belly:
        for x, y in pts:
            col = [yy for xx, yy in pts if xx == x]
            t, b = min(col), max(col)
            r = (y - t) / max(1, b - t)
            if back and r < 0.33 and s.g[y][x] != ramp[2]: s.g[y][x] = back
            if belly and r > 0.7: s.g[y][x] = belly
    if eye:
        ex, ey = eye
        s.put('e', [(ex, ey)]); s.put('k', [(ex + 1, ey), (ex, ey + 1), (ex + 1, ey + 1)])
    if mouth: s.on('body', 'k', [(int(cx - rx - snout) + 1, int(cy) + 1)])
    return s

@fish
def fish_salmon(): shutil.copy(os.path.join(ROOT, 'items', 'salmon.txt'), os.path.join(ROOT, 'items', 'fish_salmon.txt'))
@fish
def fish_koi(): shutil.copy(os.path.join(ROOT, 'items', 'koi.txt'), os.path.join(ROOT, 'items', 'fish_koi.txt'))

@fish
def fish_sardine():
    s = side((15, 16, 12, 3.2), ('n', 'N', 'e'), back='T', belly='e', fins=('n', 'N', 'N'), dorsal=0.5, eye=(5, 15))
    s.on('body', 'k', [(x, 15) for x in range(10, 22, 3)])
    return s.outline()

@fish
def fish_perch():
    s = side((14, 17, 10.5, 6.5), ('y', 'Y', 'S'), back='G', belly='S', fins=('R', 'c', 'c'), dorsal=1.5, spiky=True, dorsal_at=-0.1)
    for x0 in (10, 14, 18, 22):
        s.on('body', 'g', [(x0 + (1 if y > 16 else 0), y) for y in range(11, 20)])
    return s.outline()

@fish
def fish_carp():
    s = side((14, 17, 11, 7.8), ('w', 'W', 's'), belly='s', fins=('w', 'W', 'W'), tail='round', dorsal=1.6)
    for x, y in s.where('body'):
        if (x + 2 * y) % 5 == 0: s.g[y][x] = 'w'
    s.outline().put('k', [(2, 18), (1, 19)])
    return s

@fish
def fish_mackerel():
    s = side((14, 16, 12, 4.2), ('t', 'T', 'a'), back='T', belly='e', fins=('n', 'N', 'N'), dorsal=0.8, finlets=True)
    for x in range(8, 24):
        s.on('body', 'k', [(x, 13 + (1 if (x // 2) % 2 else 0))])
    return s.outline()

@fish
def fish_bass():
    s = side((15, 16, 10.5, 6), ('G', 'l', 'L'), back='g', belly='L', fins=('g', 'G', 'G'), dorsal=1.3, spiky=True, snout=2)
    s.on('body', 'g', [(x, 16 + (x % 3 == 0)) for x in range(7, 24)])
    s.on('body', 'k', [(3, 17), (4, 17), (4, 18)])
    return s.outline()

@fish
def fish_trout():
    s = side((14, 16, 11.5, 5), ('G', 'l', 'L'), back='G', belly='e', fins=('G', 'l', 'l'), dorsal=0.9, tail='square')
    s.on('body', 'c', [(x, y) for x in range(7, 25) for y in (16, 17)])
    s.on('body', 'k', [(9, 13), (13, 12), (17, 13), (21, 12), (11, 19), (19, 19)])
    return s.outline()

@fish
def fish_catfish():
    s = side((15, 17, 12.5, 5), ('n', 'N', 'N'), back='K', belly='Q', fins=('n', 'n', 'N'), tail='round', dorsal=0.7, eye=(6, 15), anal=True)
    s.outline()
    # long whiskers, light enough to show on dark
    s.put('N', [(2, 17), (1, 17), (0, 16), (2, 19), (1, 20), (0, 21), (3, 20), (3, 21), (2, 22), (2, 23), (1, 15), (0, 14)])
    return s

@fish
def fish_puffer():
    s = Sprite()
    s.ell('fin', 26, 16, 3, 3.6)
    for a in range(0, 360, 36):   # spikes all round
        r = math.radians(a + 10)
        s.stroke(f'sp{a}', [(14 + 9 * math.cos(r), 16 + 9 * math.sin(r)), (14 + 12.5 * math.cos(r), 16 + 12.5 * math.sin(r))], 1.1, 0.5)
        s.ramp(f'sp{a}', 'y', 'y', 'Y')
    s.circ('body', 14, 16, 9.5)
    s.ramp('fin', 'y', 'Y', 'Y').ramp('body', 'y', 'Y', 'S').render()
    for x, y in s.where('body'):
        if y > 19: s.g[y][x] = 'S'
        elif (x * 7 + y * 3) % 11 == 0: s.g[y][x] = 'w'
    s.put('e', [(8, 12)]); s.put('k', [(9, 12), (8, 13), (9, 13), (5, 17), (6, 17)])
    return s.outline()

@fish
def fish_tuna():
    s = side((14, 16, 12, 6), ('p', 'P', 'q'), back='p', belly='e', tail='crescent', fins=('y', 'Y', 'Y'), dorsal=1.0, finlets=True)
    s.on('body', 'Y', [(x, 21) for x in range(18, 25, 2)] + [(x, 11) for x in range(18, 25, 2)])
    s.on('body', 'N', [(x, 17) for x in range(6, 22)])
    return s.outline()

@fish
def fish_swordfish():
    s = side((17, 17, 10.5, 5), ('p', 'P', 'q'), back='p', belly='Q', tail='crescent', fins=('p', 'P', 'P'), dorsal=1.8, eye=(9, 15))
    s.stroke('bill', [(7, 16.5), (0.5, 15.5)], 1.0, 0.6)
    s.ramp('bill', 'n', 'N', 'N')
    for x, y in s.where('bill'): s.g[y][x] = 'N'
    return s.outline()

def octopod(s, head, ramp, arms, r0=2.4):
    for i, a in enumerate(arms): s.stroke(f'arm{i}', a, r0, 1.0); s.ramp(f'arm{i}', *ramp)
    s.ell('head', *head); s.ramp('head', *ramp)

@fish
def fish_octopus():
    s = Sprite()
    octopod(s, (16, 11, 8, 7.5), ('r', 'R', 'c'), [
        [(10, 15), (5, 20), (4, 26), (7, 28)], [(13, 17), (11, 24), (12, 30)], [(16, 18), (16, 25), (18, 30)],
        [(19, 17), (21, 24), (24, 29)], [(22, 15), (27, 19), (28, 25), (26, 27)]])
    s.render()
    s.on('head', 'S', [(12, 6), (13, 6), (12, 7)])
    s.put('e', [(13, 11), (19, 11)]); s.put('k', [(14, 11), (20, 11), (13, 12), (14, 12), (19, 12), (20, 12)])
    for i in range(5): s.on(f'arm{i}', 'S', [(x, y) for x, y in s.where(f'arm{i}') if (x + y) % 5 == 0])
    return s.outline()

@fish
def fish_shark():
    s = side((14, 17, 12, 5.5), ('n', 'N', 'N'), back='n', belly='e', tail='crescent', fins=('n', 'n', 'N'), dorsal=2.0, eye=(6, 15))
    s.on('body', 'k', [(9, 16), (10, 17), (11, 16), (10, 15)])
    s.on('body', 'k', [(3, 19), (4, 19), (5, 19)])
    return s.outline()

@fish
def fish_coelacanth():
    s = side((14, 16, 11, 6), ('p', 'P', 'q'), back='p', belly='q', tail='round', fins=('p', 'P', 'P'), dorsal=1.1)
    s.ell('lobe', 12, 24, 2, 3, 20).ell('lobe', 19, 24, 2, 3, -20).ramp('lobe', 'p', 'P', 'P')
    s.render()
    s.on('body', 'e', [(x, y) for x, y in s.where('body') if (x * 5 + y * 3) % 9 == 0])
    s.put('e', [(5, 14)]); s.put('k', [(6, 14), (5, 15), (6, 15)])
    return s.outline()

@fish
def fish_kraken():
    s = Sprite()
    # Dark red, pointed mantle, slit eyes and a beak: nothing like Oct
    arms = [[(9, 17), (3, 20), (2, 27), (6, 31)], [(12, 19), (8, 25), (10, 31)], [(16, 20), (17, 26), (14, 31)],
            [(20, 19), (25, 24), (23, 31)], [(23, 17), (29, 20), (30, 27), (27, 31)], [(9, 14), (3, 10), (2, 4), (5, 2)], [(23, 14), (29, 10), (30, 4), (27, 2)]]
    for i, a in enumerate(arms): s.stroke(f'arm{i}', a, 2.6, 1.0); s.ramp(f'arm{i}', 'r', 'R', 'c')
    s.poly('head', [(16, 0.5), (24, 9), (23, 18), (9, 18), (8, 9)])
    s.ramp('head', 'r', 'R', 'c').render()
    for i in range(7): s.on(f'arm{i}', 'S', [(x, y) for x, y in s.where(f'arm{i}') if (x + 2 * y) % 6 == 0])
    s.put('Y', [(11, 11), (12, 11), (13, 12), (21, 11), (20, 11), (19, 12)])        # slit eyes
    s.put('k', [(10, 10), (11, 10), (12, 10), (22, 10), (21, 10), (20, 10)])        # brows
    s.put('S', [(15, 15), (16, 15), (17, 15), (16, 16)]); s.put('s', [(15, 16), (17, 16), (16, 17)])  # beak
    return s.outline()

@fish
def fish_minnow():
    s = side((15, 16, 7, 2.6), ('G', 'l', 'L'), back='G', belly='e', fins=('G', 'l', 'l'), dorsal=0.4, eye=(10, 15))
    s.on('body', 'k', [(x, 16) for x in range(11, 22, 2)])
    return s.outline()

@fish
def fish_crayfish():
    s = Sprite()
    # Side-on, facing left: segmented tail fanning right, big claws reaching forward
    for i, x in enumerate(range(12, 25, 3)): s.ell(f'seg{i}', x, 18, 2.4, 3.6 - i * 0.3); s.ramp(f'seg{i}', 'r', 'R', 'c')
    s.ell('tail', 28, 18, 2.4, 4.2).ramp('tail', 'r', 'R', 'c')
    s.ell('head', 9, 17, 4.6, 4.2).ramp('head', 'r', 'R', 'c')
    s.stroke('arm', [(7, 14), (4, 11)], 1.4).stroke('arm', [(7, 20), (5, 23)], 1.4).ramp('arm', 'r', 'R', 'R')
    s.ell('claw', 4, 8.5, 4, 2.4, -15).ell('claw', 4.5, 25, 4, 2.4, 15).ramp('claw', 'r', 'R', 'c')
    s.render()
    s.put('k', [(1, 8), (2, 8), (1, 25), (2, 25)])          # claw pincers
    s.put('e', [(8, 15)]); s.put('k', [(9, 15)])
    s.outline()
    s.put('k', [(x, 22 + (x % 2)) for x in range(11, 24, 3)] + [(5, 14), (3, 13), (1, 13)])
    return s

@fish
def fish_eel():
    s = Sprite()
    s.stroke('body', [(4, 12), (11, 9), (17, 15), (23, 21), (29, 19)], 3.0, 1.2)
    s.ramp('body', 'w', 'W', 's').render()
    s.put('e', [(4, 11)]); s.put('k', [(5, 11), (2, 13)])
    return s.outline()

@fish
def fish_pike():
    s = side((17, 16, 12, 3.8), ('G', 'l', 'L'), back='g', belly='L', fins=('G', 'G', 'l'), dorsal=0.9, eye=(7, 14), dorsal_at=1.0, snout=3)
    s.on('body', 'Y', [(x, y) for x, y in s.where('body') if (x * 3 + y * 5) % 7 == 0 and 13 < y < 19])
    s.on('body', 'k', [(3, 17), (4, 17), (5, 17)])
    return s.outline()

@fish
def fish_sturgeon():
    s = side((16, 17, 12.5, 4.2), ('n', 'N', 'Q'), back='n', belly='Q', fins=('n', 'N', 'N'), dorsal=0.6, eye=(7, 15), tail='hetero', snout=3, dorsal_at=0.9)
    s.on('body', 'e', [(x, 14) for x in range(8, 26, 3)] + [(x, 19) for x in range(9, 26, 4)])
    s.outline().put('k', [(4, 20), (4, 21), (6, 21), (6, 22)])
    return s

@fish
def fish_clownfish():
    s = side((14, 16, 10.5, 6.5), ('R', 'c', 'c'), fins=('R', 'c', 'c'), tail='round', dorsal=1.0)
    for x0 in (9, 16, 22):
        for y in range(9, 24):
            s.on('body', 'e', [(x0, y), (x0 + 1, y)]); s.on('body', 'k', [(x0 - 1, y), (x0 + 2, y)])
    s.put('e', [(5, 14)]); s.put('k', [(6, 14), (5, 15), (6, 15)])
    return s.outline()

@fish
def fish_seahorse():
    s = Sprite()
    s.stroke('body', [(15, 8), (19, 14), (17, 21), (12, 25), (14, 29), (18, 28)], 3.4, 1.0)
    s.ell('head', 14, 7, 4, 3.2, -20).stroke('head', [(11, 8), (5, 10)], 1.2, 1.0)
    s.ell('fin', 22, 16, 2, 3.5)
    s.ramp('body', 'y', 'Y', 'S').ramp('head', 'y', 'Y', 'S').ramp('fin', 'Y', 'S', 'S').render()
    s.on('body', 'y', [(x, y) for x, y in s.where('body') if y % 3 == 0])
    s.put('e', [(14, 6)]); s.put('k', [(15, 6)])
    s.put('y', [(16, 3), (14, 3), (18, 4)])
    return s.outline()

@fish
def fish_turtle():
    s = Sprite()
    s.ell('flip', 7, 10, 5, 2.4, -35).ell('flip', 25, 10, 5, 2.4, 35).ell('flip', 9, 24, 3.5, 2, 35).ell('flip', 23, 24, 3.5, 2, -35)
    s.ell('head', 16, 5, 3.4, 3.6)
    s.ell('shell', 16, 17, 9.5, 10)
    s.ramp('flip', 'G', 'l', 'L').ramp('head', 'G', 'l', 'L').ramp('shell', 'w', 'W', 's').render()
    s.on('shell', 'w', [(x, y) for x, y in s.where('shell') if abs(x - 16) + abs(y - 17) in (5, 6) or (abs(x - 16) < 1 and y in range(8, 27))])
    s.put('k', [(15, 4), (17, 4)])
    return s.outline()

@fish
def fish_lionfish():
    s = side((15, 18, 9, 5.5), ('R', 'c', 'S'), fins=('R', 'c', 'S'), tail='round', dorsal=0)
    for i, a in enumerate(range(-150, -30, 20)):
        r = math.radians(a); s.stroke(f'sp{i}', [(15, 14), (15 + 13 * math.cos(r), 18 + 13 * math.sin(r))], 0.9, 0.6); s.ramp(f'sp{i}', 'R', 'c', 'c')
    s.ell('pec', 13, 25, 6, 2.5, 20).ramp('pec', 'R', 'c', 'S')
    s.render()
    for x0 in range(8, 24, 3): s.on('body', 'S', [(x0, y) for y in range(12, 24)])
    s.put('e', [(8, 16)]); s.put('k', [(9, 16), (8, 17), (9, 17)])
    return s.outline()

@fish
def fish_manta():
    s = Sprite()
    s.poly('wing', [(16, 7), (31, 17), (16, 23), (1, 17)])
    s.ell('horn', 12, 8, 1.5, 3, -20).ell('horn', 20, 8, 1.5, 3, 20)
    s.stroke('tail', [(16, 22), (17, 27), (20, 31)], 0.9, 0.6)
    s.ramp('wing', 't', 'T', 'a').ramp('horn', 't', 'T', 'T').ramp('tail', 't', 't', 'T').render()
    s.on('wing', 'A', [(x, y) for x, y in s.where('wing') if y > 18 and abs(x - 16) < 8])
    s.put('k', [(13, 11), (19, 11)])
    return s.outline()

@fish
def fish_crab():
    s = Sprite()
    for i, (a, b) in enumerate((((9, 19), (3, 24)), ((10, 21), (5, 28)), ((23, 19), (29, 24)), ((22, 21), (27, 28)))):
        s.stroke(f'leg{i}', [a, b], 1.2, 0.8); s.ramp(f'leg{i}', 'r', 'R', 'R')
    s.stroke('arm', [(9, 15), (5, 10)], 1.6).stroke('arm', [(23, 15), (27, 10)], 1.6)
    s.ell('claw', 5, 7, 4, 3, -20).ell('claw', 27, 7, 4, 3, 20)
    s.ell('shell', 16, 18, 10, 6.5)
    s.ramp('arm', 'r', 'R', 'R').ramp('claw', 'r', 'R', 'c').ramp('shell', 'r', 'R', 'c').render()
    s.put('k', [(4, 5), (5, 5), (27, 5), (28, 5)])
    s.put('e', [(13, 13), (19, 13)]); s.put('k', [(13, 12), (19, 12), (13, 11), (19, 11)])
    return s.outline()

@fish
def fish_jellyfish():
    s = Sprite()
    # The bell first; tentacles and arms start inside its rim (no gap) and flow down from it
    s.ell('bell', 16, 11, 12, 9.5).clear(lambda x, y: y > 15.5 and s.own[int(y)][int(x)] == 'bell')
    for i, x0 in enumerate((7, 11, 21, 25)):
        s.stroke(f't{i}', [(x0, 13), (x0 + (2 if i < 2 else -2), 20), (x0, 25), (x0 + (2 if i < 2 else -2), 31)], 1.3, 0.7); s.ramp(f't{i}', 'q', 'q', 'Q')
    s.stroke('arm', [(13, 13), (12, 21), (14, 25), (12, 29)], 2.4, 1.2).stroke('arm', [(19, 13), (20, 21), (18, 25), (20, 29)], 2.4, 1.2)
    s.ramp('arm', 'P', 'q', 'Q').ramp('bell', 'P', 'q', 'Q').render()
    for x, y in s.where('bell'):
        if y == 15: s.g[y][x] = 'P'            # rim line, tentacles cross it
    s.on('bell', 'e', [(9, 6), (10, 5), (8, 7), (11, 5)])
    s.on('bell', 'Q', [(7, 9), (7, 10), (8, 8), (9, 7), (12, 5), (13, 5)])
    return s.outline()

@fish
def fish_hammerhead():
    s = Sprite()
    # Top-down: the T-shaped head reads straight away
    s.stroke('tail', [(16, 22), (16, 27), (19, 31)], 1.6, 0.8).ell('tail', 13, 29, 3, 1.3, 40)
    s.ell('fin', 9, 16, 5, 1.8, 30).ell('fin', 23, 16, 5, 1.8, -30)
    s.ell('body', 16, 15, 4.2, 10)
    s.ell('head', 16, 5, 12, 2.6)
    s.ramp('tail', 'n', 'N', 'N').ramp('fin', 'n', 'n', 'N').ramp('body', 'n', 'N', 'Q').ramp('head', 'n', 'N', 'Q').render()
    s.put('k', [(4, 5), (28, 5)])
    s.on('body', 'Q', [(16, y) for y in range(9, 20)])
    return s.outline()

@fish
def fish_whale():
    s = Sprite()
    s.poly('tail', [(24, 18), (31, 10), (29, 18), (31, 26)])
    s.poly('body', [(2, 10), (16, 9), (25, 15), (26, 19), (16, 24), (2, 23)])
    s.ell('body', 4, 16.5, 3, 6.5)
    s.ramp('tail', 'n', 'N', 'N').ramp('body', 'n', 'N', 'Q').render()
    s.on('body', 'Q', [(x, y) for x, y in s.where('body') if y > 21])
    s.put('k', [(10, 15), (x for x in [])] if False else [(10, 15)])
    s.put('k', [(3, 20), (4, 20), (5, 21), (6, 21), (7, 21)])
    s.outline()
    s.put('A', [(14, 6), (13, 4), (15, 4), (12, 2), (16, 2)])  # spout
    return s

@fish
def fish_nautilus():
    s = Sprite()
    for i in range(5): s.stroke(f'arm{i}', [(8, 18), (3 + i * 0.5, 20 + i * 2), (2, 22 + i * 2)], 1.0, 0.7); s.ramp(f'arm{i}', 'w', 'W', 's')
    s.circ('shell', 17, 16, 11.5)
    s.ramp('shell', 'w', 'S', 'e').render()
    for k in range(0, 380, 3):  # spiral and stripes
        t = math.radians(k); r = 2 + k / 45
        x, y = int(17 + r * math.cos(t)), int(16 + r * math.sin(t))
        s.on('shell', 'W', [(x, y)])
    for a in range(200, 340, 22):
        t = math.radians(a); s.on('shell', 'R', [(int(17 + 9 * math.cos(t)), int(16 + 9 * math.sin(t))), (int(17 + 10 * math.cos(t)), int(16 + 10 * math.sin(t)))])
    s.put('k', [(8, 15)])
    return s.outline()

@fish
def fish_gulper():
    s = Sprite()
    # A huge mouth, then a long thin whip of a body with a glowing tip
    s.stroke('tail', [(12, 15), (18, 18), (23, 15), (27, 19), (30, 24)], 2.6, 0.6)
    s.ell('jaw', 8, 14, 7, 6.5)
    s.ramp('tail', 'n', 'N', 'N').ramp('jaw', 'n', 'N', 'Q').render()
    s.on('jaw', 'k', [(x, y) for x, y in s.where('jaw') if 2 < x < 11 and 12 < y < 18])
    s.on('jaw', 'r', [(x, y) for x, y in s.where('jaw') if 4 < x < 9 and 14 < y < 17])
    s.on('jaw', 'e', [(x, 12) for x in range(3, 11, 2)] + [(x, 17) for x in range(4, 11, 2)])
    s.put('Y', [(9, 10)])
    s.outline()
    s.put('a', [(30, 25), (31, 26), (29, 26)])
    return s

@fish
def fish_vampsquid():
    s = Sprite()
    s.poly('web', [(8, 16), (24, 16), (29, 27), (16, 30), (3, 27)])
    s.ell('mantle', 16, 11, 7, 8)
    s.ell('fin', 9, 6, 3, 1.6, -35).ell('fin', 23, 6, 3, 1.6, 35)
    s.ramp('web', 'r', 'r', 'R').ramp('mantle', 'r', 'R', 'c').ramp('fin', 'r', 'R', 'R').render()
    s.on('web', 'k', [(x, 28) for x in range(5, 28, 4)])
    s.put('a', [(13, 12), (19, 12)]); s.put('A', [(13, 11), (19, 11)])
    return s.outline()

@fish
def fish_serpent():
    s = Sprite()
    s.stroke('body', [(26, 6), (20, 3), (12, 7), (9, 15), (17, 19), (25, 22), (21, 29), (11, 28)], 3.0, 1.4)
    s.ell('head', 26, 7.5, 4, 3, 10)
    s.ramp('body', 'T', 'a', 'A').ramp('head', 'T', 'a', 'A').render()
    s.on('body', 'Y', [(x, y) for x, y in s.where('body') if (x + y) % 7 == 0])
    s.put('Y', [(27, 6)]); s.put('k', [(28, 6), (29, 9), (30, 9)])
    return s.outline()

@fish
def fish_seadragon():
    s = Sprite()
    s.stroke('body', [(6, 9), (14, 13), (19, 19), (17, 25), (22, 28)], 2.0, 0.8)
    s.stroke('body', [(6, 9), (1, 10)], 0.9)
    for i, (x, y, a) in enumerate(((12, 9, -40), (16, 11, 30), (21, 16, 40), (14, 18, -30), (20, 22, 45), (13, 24, -40), (24, 25, 30))):
        s.ell(f'leaf{i}', x, y, 3.2, 1.4, a); s.ramp(f'leaf{i}', 'G', 'l', 'L')
    s.ramp('body', 'y', 'Y', 'S').render()
    s.put('k', [(6, 8)])
    return s.outline()

@fish
def fish_leviathan():
    s = Sprite()
    s.stroke('body', [(31, 28), (24, 24), (20, 14), (14, 8)], 5.0, 4.0)
    s.ell('head', 10, 9, 8, 6, -15)
    s.ramp('body', 't', 'T', 'a').ramp('head', 't', 'T', 'a').render()
    s.on('head', 'k', [(x, 12) for x in range(3, 12)] + [(4, 13), (6, 13), (8, 13)])
    s.on('head', 'e', [(5, 11), (7, 11), (9, 11)])
    s.put('Y', [(10, 6), (11, 6)]); s.put('R', [(11, 7)])
    s.outline()
    for x, y in ((14, 2), (19, 6), (24, 12), (27, 18)): s.put('A', [(x, y), (x + 1, y - 1)])
    return s

if __name__ == '__main__':
    for name, fn in F.items():
        s = fn()
        if s: s.save('items', name)
    print('ok', len(F))
