"""Tools (22) and pets (4), drawn with px.py. Run: python3 scripts/sprites/tools.py
Pickaxes, rods and the first shovels share a base recoloured by tier; the top tiers and every weapon
have their own drawing."""
import math, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from px import Sprite

T = {}
def tool(fn): T[fn.__name__] = fn; return fn
HANDLE = ('w', 'W', 's')

def pickaxe(head, handle=HANDLE, glint='e'):
    s = Sprite()
    s.stroke('handle', [(25, 28), (11, 11)], 1.6).ramp('handle', *handle)
    s.stroke('head', [(3, 13), (8, 7), (16, 4), (23, 6), (28, 11)], 2.4, 1.0).ramp('head', *head)
    s.ell('band', 12.5, 8.5, 2.6, 2.6).ramp('band', 'n', 'N', 'N')
    s.render()
    s.on('head', glint, [(8, 6), (9, 5), (16, 3)])
    return s.outline()

@tool
def pick_wood(): return pickaxe(('w', 'W', 's'), ('r', 'w', 'W'))
@tool
def pick_stone(): return pickaxe(('n', 'N', 'Q'))
@tool
def pick_iron(): return pickaxe(('K', 'n', 'e'))
@tool
def pick_gold(): return pickaxe(('y', 'Y', 'S'))
@tool
def pick_diamond(): return pickaxe(('a', 'A', 'e'))

@tool
def pick_drill():
    s = Sprite()
    s.poly('bit', [(14, 11), (14, 21), (2, 16)]).ramp('bit', 'n', 'N', 'e')
    s.poly('body', [(13, 9), (26, 9), (26, 23), (13, 23)]).ramp('body', 'y', 'Y', 'S')
    s.poly('grip', [(20, 23), (25, 23), (27, 30), (21, 30)]).ramp('grip', 'k', 'K', 'n')
    s.render()
    s.on('bit', 'n', [(x, y) for x, y in s.where('bit') if (x + y) % 3 == 0])
    s.on('body', 'k', [(x, 16) for x in range(15, 25)]); s.on('body', 'R', [(23, 12), (24, 12)])
    return s.outline()

@tool
def pick_excavator():
    s = Sprite()
    s.poly('track', [(2, 24), (20, 24), (22, 29), (4, 29)]).ramp('track', 'k', 'K', 'n')
    s.poly('cab', [(5, 14), (16, 14), (16, 24), (5, 24)]).ramp('cab', 'y', 'Y', 'S')
    s.stroke('arm', [(14, 16), (23, 6), (28, 14)], 1.8).ramp('arm', 'y', 'Y', 'S')
    s.poly('bucket', [(25, 14), (31, 14), (30, 20), (26, 20)]).ramp('bucket', 'n', 'N', 'Q')
    s.render()
    s.on('cab', 'A', [(x, y) for x in range(7, 12) for y in range(16, 19)])
    s.on('track', 'n', [(x, 26) for x in range(5, 20, 3)])
    return s.outline()

def rod(pole, reel=('n', 'N', 'Q'), lure='R'):
    s = Sprite()
    s.stroke('pole', [(4, 29), (17, 15), (28, 3)], 2.2, 1.0).ramp('pole', *pole)
    s.stroke('grip', [(3, 30), (8, 25)], 2.6).ramp('grip', 'k', 'K', 'n')
    s.circ('reel', 10, 23, 3.8).ramp('reel', *reel)
    s.render()
    s.outline()
    for i in range(8): s.put('Q', [(28 + (1 if i > 3 else 0), 4 + i * 2)])   # the line
    s.put(lure, [(29, 20), (30, 21), (29, 22)]); s.put('e', [(29, 20)])
    return s

@tool
def rod_old(): return rod(('w', 'W', 's'))
@tool
def rod_fiberglass(): return rod(('y', 'Y', 'S'))
@tool
def rod_carbon(): return rod(('k', 'K', 'n'), ('R', 'c', 'c'))
@tool
def rod_pro(): return rod(('t', 'T', 'a'), ('y', 'Y', 'S'), 'Y')

@tool
def rod_legend():
    s = Sprite()
    s.stroke('pole', [(4, 29), (17, 15), (28, 3)], 1.8, 0.8).ramp('pole', 'y', 'Y', 'S')
    s.circ('reel', 9, 24, 3.6).ramp('reel', 'p', 'P', 'q')
    s.render()
    s.on('pole', 'P', [(12, 21), (20, 12), (24, 8)])
    s.outline()
    for i in range(8): s.put('Q', [(28 + (1 if i > 3 else 0), 4 + i * 2)])
    s.put('Y', [(29, 20), (30, 21), (29, 22), (28, 21)])
    s.put('e', [(2, 3), (3, 2), (3, 4), (4, 3), (30, 28)])
    return s

@tool
def weapon_slingshot():
    s = Sprite()
    s.stroke('fork', [(16, 30), (16, 18), (9, 9), (8, 4)], 2.0, 1.4).stroke('fork', [(16, 18), (23, 9), (24, 4)], 2.0, 1.4).ramp('fork', 'w', 'W', 's')
    s.ell('pouch', 16, 11, 3, 2).ramp('pouch', 'r', 'R', 'R')
    s.render()
    s.put('k', [(9, 6), (10, 7), (11, 8), (12, 9), (13, 10), (19, 10), (20, 9), (21, 8), (22, 7), (23, 6)])
    return s.outline()

@tool
def weapon_bow():
    s = Sprite()
    s.stroke('bow', [(9, 2), (19, 9), (22, 16), (19, 23), (9, 30)], 1.6).ramp('bow', 'w', 'W', 's')
    s.stroke('arrow', [(4, 16), (27, 16)], 0.6).ramp('arrow', 'N', 'N', 'N')
    s.poly('tip', [(27, 13.5), (31, 16), (27, 18.5)]).ramp('tip', 'n', 'N', 'Q')
    s.render()
    s.put('Q', [(9, y) for y in range(4, 29)])
    s.put('R', [(4, 14), (5, 15), (4, 18), (5, 17)])
    return s.outline()

@tool
def weapon_crossbow():
    s = Sprite()
    s.stroke('stock', [(8, 29), (16, 16), (23, 4)], 1.8).ramp('stock', 'w', 'W', 's')
    s.stroke('limb', [(5, 9), (16, 12), (27, 17)], 1.4).ramp('limb', 'n', 'N', 'Q')
    s.render()
    s.put('Q', [(6, 11), (8, 14), (10, 17), (12, 20), (27, 19), (24, 21), (21, 22), (18, 22)])
    s.put('n', [(22, 3), (23, 2)])
    return s.outline()

@tool
def weapon_rifle():
    s = Sprite()
    s.stroke('barrel', [(14, 18), (30, 3)], 1.2).ramp('barrel', 'K', 'n', 'N')
    s.poly('stock', [(2, 27), (9, 21), (16, 16), (18, 19), (11, 25), (6, 31)]).ramp('stock', 'w', 'W', 's')
    s.render()
    s.put('k', [(13, 21), (14, 22), (15, 21)])
    s.put('N', [(22, 9), (23, 8)])
    return s.outline()

@tool
def weapon_harpoon():
    s = Sprite()
    s.stroke('shaft', [(3, 29), (24, 8)], 1.3).ramp('shaft', 'T', 'a', 'A')
    s.poly('head', [(22, 6), (30, 2), (26, 10)]).ramp('head', 'y', 'Y', 'S')
    s.stroke('barb', [(24, 8), (21, 6)], 0.7).stroke('barb', [(24, 8), (26, 11)], 0.7).ramp('barb', 'y', 'Y', 'Y')
    s.render()
    s.outline()
    s.put('p', [(5, 27), (6, 26), (7, 27), (6, 28)])   # a little octopus charm
    s.put('Q', [(2, 25), (1, 22), (2, 19)])            # the line
    return s

def shovel(blade, handle=HANDLE, small=False):
    s = Sprite()
    s.stroke('handle', [(24, 4), (12, 18)], 1.3).ramp('handle', *handle)
    s.ell('grip', 25, 3.5, 3, 1.6, 40).ramp('grip', *handle)
    if small: s.ell('blade', 8.5, 23, 4, 6.5, 40)
    else: s.poly('blade', [(13, 15), (19, 21), (10, 30), (3, 30), (4, 23)])
    s.ramp('blade', *blade).render()
    s.on('blade', 'e', [(7, 24), (8, 23)])
    return s.outline()

@tool
def shovel_trowel(): return shovel(('n', 'N', 'Q'), small=True)
@tool
def shovel_spade(): return shovel(('n', 'N', 'Q'))
@tool
def shovel_steel(): return shovel(('K', 'n', 'e'), ('t', 'T', 'a'))

@tool
def shovel_auger():
    s = Sprite()
    s.stroke('screw', [(16, 14), (16, 30)], 1.6).ramp('screw', 'n', 'N', 'Q')
    for y in range(15, 30, 3): s.ell(f't{y}', 16, y, 5 - (y - 15) / 5, 1.0, -15).ramp(f't{y}', 'n', 'N', 'Q')
    s.poly('motor', [(9, 4), (23, 4), (23, 14), (9, 14)]).ramp('motor', 'R', 'c', 'c')
    s.stroke('bar', [(3, 8), (29, 8)], 1.2).ramp('bar', 'k', 'K', 'n')
    s.render()
    s.put('Y', [(14, 9), (15, 9)])
    return s.outline()

@tool
def shovel_treasure():
    s = Sprite()
    s.poly('bit', [(12, 19), (20, 19), (16, 31)]).ramp('bit', 'y', 'Y', 'S')
    s.poly('body', [(9, 6), (23, 6), (23, 19), (9, 19)]).ramp('body', 'p', 'P', 'q')
    s.stroke('handle', [(9, 9), (3, 9), (3, 15)], 1.2).stroke('handle', [(23, 9), (29, 9), (29, 15)], 1.2).ramp('handle', 'k', 'K', 'n')
    s.render()
    s.on('bit', 'y', [(x, y) for x, y in s.where('bit') if (x + y) % 3 == 0])
    s.put('Y', [(15, 11), (16, 11), (17, 12), (16, 13), (15, 13), (16, 14)])   # a gold X on the side
    return s.outline()

# Pets (shown on /pet): a friendly face for each
@tool
def pet_dog():
    s = Sprite()
    s.ell('ear', 6, 14, 3.4, 7, 15).ell('ear', 26, 14, 3.4, 7, -15)
    s.ell('head', 16, 15, 10, 9.5).ell('snout', 16, 21, 5.5, 4.2)
    s.ramp('ear', 'w', 'w', 'W').ramp('head', 'W', 's', 'S').ramp('snout', 's', 'S', 'e').render()
    s.on('head', 'S', [(x, y) for x, y in s.where('head') if abs(x - 16) < 2 and y < 13])
    s.put('k', [(12, 14), (20, 14), (15, 19), (16, 19), (17, 19), (16, 20)]); s.put('e', [(12, 13), (20, 13)])
    s.put('c', [(16, 24), (16, 25), (17, 25)])   # tongue
    return s.outline()

@tool
def pet_cat():
    s = Sprite()
    s.poly('ear', [(6, 12), (7, 3), (13, 8)]).poly('ear', [(26, 12), (25, 3), (19, 8)])
    s.ell('head', 16, 17, 11, 9.5)
    s.ramp('ear', 'n', 'N', 'N').ramp('head', 'n', 'N', 'Q').render()
    s.on('ear', 'c', [(8, 7), (24, 7), (8, 8), (24, 8)])
    for y0 in (11, 13): s.on('head', 'n', [(x, y0) for x in range(13, 20, 3)])
    s.put('l', [(11, 16), (21, 16)]); s.put('k', [(11, 17), (21, 17), (16, 20)]); s.put('c', [(15, 20), (17, 20)])
    s.outline()
    s.put('N', [(4, 19), (3, 20), (28, 19), (29, 20), (5, 21), (27, 21)])   # whiskers
    return s

@tool
def pet_parrot():
    s = Sprite()
    s.ell('body', 17, 20, 7, 10).circ('head', 15, 9, 6)
    s.poly('beak', [(8, 8), (11, 7), (11, 13), (7, 12)])
    s.ell('wing', 20, 20, 4, 8, -10).stroke('tail', [(19, 29), (22, 31)], 2)
    s.ramp('body', 'G', 'l', 'L').ramp('head', 'R', 'c', 'c').ramp('beak', 'y', 'Y', 'S').ramp('wing', 'p', 'P', 'q').ramp('tail', 'p', 'P', 'q').render()
    s.put('e', [(14, 8)]); s.put('k', [(15, 8)])
    s.on('wing', 'Y', [(19, 15), (20, 14)])
    return s.outline()

@tool
def pet_octopus():
    # A baby octopus, teal so it never looks like Oct himself
    s = Sprite()
    for i, a in enumerate([[(10, 18), (6, 24), (7, 29)], [(14, 20), (13, 27)], [(18, 20), (19, 27)], [(22, 18), (26, 24), (25, 29)]]):
        s.stroke(f'arm{i}', a, 2.2, 1.2).ramp(f'arm{i}', 'T', 'a', 'A')
    s.ell('head', 16, 12, 9, 8.5).ramp('head', 'T', 'a', 'A').render()
    s.put('k', [(12, 12), (20, 12), (12, 13), (20, 13)]); s.put('e', [(12, 11), (20, 11)])
    s.put('c', [(9, 15), (10, 15), (22, 15), (23, 15)]); s.put('k', [(15, 16), (16, 17), (17, 16)])
    return s.outline()

if __name__ == '__main__':
    for name, fn in T.items(): fn().save('items', name)
    print('ok', len(T))
