"""Townsfolk portraits (RPG Phase 1, docs/ART.md): 64x64 busts for Marlo, Old Grit, Wren and Sable (Oct is
assets/sprites/chars/oct.txt). Each has one silhouette that reads at 22 px: Marlo's yellow sou'wester, Grit's
helmet lamp and white beard, Wren's green hood and red feather, Sable's dark hood and gold eyes.
  python3 scripts/sprites/folk.py   (then python3 scripts/sprites/clean.py is NOT needed: portraits are hand-tuned)
"""
import math
from px import Sprite

SKIN = ('W', 's', 'S')

def eye(s, x, y, glint=True):
    s.put('k', [(x, y), (x + 1, y), (x, y + 1), (x + 1, y + 1)])
    if glint: s.put('e', [(x, y)])

def marlo():
    s = Sprite(64)
    s.ramp('body', 'k', 'p', 'P').ramp('skin', *SKIN).ramp('beard', 'k', 'K', 'n').ramp('hat', 'y', 'Y', 'Y').ramp('ear', *SKIN)
    s.ell('body', 32, 66, 29, 19)                      # broad shoulders, navy sweater
    s.ell('ear', 18, 34, 3, 4).ell('ear', 46, 34, 3, 4)
    s.ell('skin', 32, 33, 13, 14)
    s.poly('beard', [(18, 33), (20, 46), (26, 52), (32, 54), (38, 52), (44, 46), (46, 33), (42, 38), (36, 40), (28, 40), (22, 38)])
    s.ell('hat', 32, 20, 13, 9)                        # sou'wester crown
    s.poly('hat', [(11, 25), (53, 25), (56, 30), (50, 30), (44, 27), (20, 27), (14, 30), (8, 30)])  # brim, longer at the back
    s.render()
    # sweater stripes (fisherman's knit)
    for y in (52, 57):
        s.on('body', 'q', [(x, y) for x in range(64)])
    # brow: heavy and low (gruff)
    s.put('k', [(x, 29) for x in range(22, 29)] + [(x, 29) for x in range(35, 42)] + [(27, 30), (28, 30), (35, 30), (36, 30)])
    eye(s, 25, 31); eye(s, 37, 31)
    # big nose
    s.put('c', [(31, 33), (32, 33), (31, 34), (32, 34), (33, 34), (30, 35), (31, 35), (32, 35), (33, 35)])
    s.put('W', [(30, 36), (31, 36), (32, 36), (33, 36), (34, 35)])
    # mouth in the beard (flat, secretly soft)
    s.put('k', [(x, 44) for x in range(29, 36)])
    s.put('c', [(x, 45) for x in range(30, 35)])
    # hat highlight + strap
    s.put('e', [(25, 15), (26, 14), (27, 14)])
    s.on('skin', 'y', [(18, y) for y in range(28, 35)] + [(46, y) for y in range(28, 35)])
    s.outline()
    s.save('chars', 'marlo')

def grit():
    s = Sprite(64)
    s.ramp('body', 'w', 'W', 's').ramp('skin', *SKIN).ramp('beard', 'N', 'e', 'e').ramp('helm', 'n', 'N', 'e').ramp('lamp', 'y', 'Y', 'e').ramp('ear', *SKIN)
    s.ell('body', 32, 66, 27, 18)
    s.ell('ear', 19, 33, 3, 4).ell('ear', 45, 33, 3, 4)
    s.ell('skin', 32, 32, 12, 13)
    # the long white beard, down to the chest
    s.poly('beard', [(20, 34), (19, 44), (23, 54), (28, 61), (32, 63), (36, 61), (41, 54), (45, 44), (44, 34), (40, 39), (35, 41), (29, 41), (24, 39)])
    s.ell('helm', 32, 21, 15, 10)
    s.poly('helm', [(14, 24), (50, 24), (51, 27), (13, 27)])   # brim
    s.circ('lamp', 32, 18, 4)
    s.render()
    # suspenders
    for x in (22, 23, 41, 42): s.on('body', 'w', [(x, y) for y in range(46, 64)])
    # bushy white brows hiding the eyes
    s.put('e', [(x, 29) for x in range(22, 29)] + [(x, 29) for x in range(35, 42)] + [(x, 30) for x in range(23, 29)] + [(x, 30) for x in range(35, 41)])
    s.put('N', [(x, 31) for x in range(24, 28)] + [(x, 31) for x in range(36, 40)])
    s.put('k', [(25, 32), (26, 32), (37, 32), (38, 32)])       # eyes, just peeking out
    # round red nose and a wrinkle
    s.put('c', [(31, 33), (32, 33), (30, 34), (31, 34), (32, 34), (33, 34), (30, 35), (31, 35), (32, 35), (33, 35), (31, 36), (32, 36)])
    s.put('R', [(33, 35), (32, 36)])
    s.on('skin', 'W', [(x, 25) for x in range(27, 37)])
    # moustache
    s.put('N', [(x, 38) for x in range(26, 39)] + [(25, 39), (39, 39)])
    # lamp glint and helmet shine
    s.put('e', [(31, 17), (32, 17), (31, 18)])
    s.put('e', [(22, 16), (23, 15), (24, 14)])
    s.outline()
    s.save('chars', 'grit')

def wren():
    s = Sprite(64)
    s.ramp('cloak', 'g', 'G', 'l').ramp('hood', 'g', 'G', 'l').ramp('skin', *SKIN).ramp('hair', 'w', 'W', 'W').ramp('feather', 'r', 'R', 'c').ramp('strap', 'w', 'W', 'W')
    s.ell('cloak', 32, 66, 26, 18)
    # hood: a pointed cowl round the face
    s.poly('hood', [(15, 50), (14, 32), (18, 20), (26, 13), (34, 9), (44, 14), (50, 24), (50, 50), (44, 46), (20, 46)])
    s.ell('skin', 32, 33, 11, 13)
    s.poly('hair', [(21, 28), (24, 22), (31, 20), (40, 22), (43, 28), (39, 25), (34, 27), (29, 24), (25, 27)])
    s.ell('feather', 13, 15, 3.2, 10, ang=-28)   # a feather tucked in the hood, leaning back
    s.stroke('strap', [(18, 50), (34, 56), (48, 63)], 1.6)
    s.render()
    # sharp, narrow eyes
    s.put('k', [(25, 32), (26, 32), (27, 32), (37, 32), (38, 32), (39, 32)])
    s.put('a', [(26, 33), (38, 33)])
    s.put('k', [(25, 33), (27, 33), (37, 33), (39, 33)])
    s.put('W', [(24, 30), (25, 30), (26, 30), (27, 30), (37, 30), (38, 30), (39, 30), (40, 30)])  # straight brows
    # freckles, nose, small dry smile
    s.put('W', [(24, 36), (26, 37), (38, 37), (40, 36), (32, 36), (32, 35)])
    s.put('k', [(30, 41), (31, 41), (32, 41), (33, 41), (34, 40)])
    # feather: centre vein and the quill
    s.put('r', [(17, 24), (16, 22), (15, 20), (14, 18), (13, 16), (12, 14), (11, 12), (10, 10)])
    s.put('k', [(18, 26), (18, 27)])
    s.put('e', [(30, 15), (29, 16)])            # hood highlight
    s.outline()
    s.save('chars', 'wren')

def sable():
    s = Sprite(64)
    s.ramp('coat', 'k', 'K', 'p').ramp('hood', 'k', 'K', 'p').ramp('lining', 'r', 'r', 'r').ramp('skin', *SKIN).ramp('shade', 'k', 'K', 'K').ramp('coin', 'y', 'Y', 'e')
    s.ell('coat', 32, 66, 27, 18)
    s.poly('coat', [(20, 48), (24, 40), (32, 46), (40, 40), (44, 48)])   # high collar
    s.poly('hood', [(13, 52), (12, 30), (17, 16), (27, 8), (37, 8), (47, 16), (52, 30), (51, 52), (44, 44), (20, 44)])
    s.ell('lining', 32, 32, 14, 15)    # the hood's dark red inside, a thin ring round the face
    s.ell('skin', 32, 33, 11, 12)
    s.circ('coin', 49, 52, 5)
    s.render()
    # gold eyes in the shadow, half-lidded
    s.put('k', [(24, 29), (25, 29), (26, 29), (27, 29), (28, 29), (36, 29), (37, 29), (38, 29), (39, 29), (40, 29)])   # heavy lids
    # gold eyes in dark sockets (gold on skin has no contrast)
    for ex in (24, 36):
        s.put('K', [(ex, 30), (ex + 4, 30)])
        s.put('Y', [(ex + 1, 30), (ex + 2, 30)])
        s.put('k', [(ex + 3, 30)])
        s.put('W', [(ex + i, 31) for i in range(5)])
    # the hood's shadow: the top of the face a shade darker
    s.on('skin', 'W', [(x, y) for y in range(20, 27) for x in range(64)])
    s.put('W', [(36, 27), (37, 26), (38, 26), (39, 26)])   # one raised brow
    # sly smirk (one side up) and a gold earring
    s.put('k', [(28, 39), (29, 39), (30, 39), (31, 39), (32, 39), (33, 38), (34, 37)])
    s.put('W', [(31, 35), (32, 35), (32, 34)])
    s.put('Y', [(21, 37), (21, 38)])
    # coin: a ₪-ish mark and a glint, thumb under it
    s.put('y', [(48, 51), (50, 51), (48, 53), (50, 53), (49, 52)])
    s.put('e', [(47, 49), (48, 48)])
    s.put('s', [(46, 57), (47, 57), (48, 57), (49, 57), (47, 58), (48, 58)])
    s.outline()
    s.save('chars', 'sable')

for f in (marlo, grit, wren, sable): f()
print('townsfolk portraits written to assets/sprites/chars')
