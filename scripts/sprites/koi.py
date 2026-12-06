"""Golden Koi, redrawn for the big catch picture: one connected silhouette (body, fan tail, dorsal and
pectoral fins share an outline), a plain gold face with a clear eye, coral patches only on the back."""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from px import Sprite

s = Sprite()
# fan tail joined to the body (no gap), long dorsal along the back, one pectoral fin
s.poly('fin', [(20, 12), (26, 6), (31, 4), (29, 11), (27, 16), (29, 21), (31, 28), (26, 26), (20, 20)])
s.poly('fin', [(8, 11), (11, 7), (17, 6), (21, 10)])
s.poly('fin', [(11, 20), (15, 21), (11, 26), (8, 24)])
s.ell('body', 13, 16, 10.5, 6.2)
s.ramp('fin', 'y', 'Y', 'S').ramp('body', 'y', 'Y', 'S').render()
# fin rays: lines from the tail root outwards (whole lines, never single pixels)
def line(a, b):
    n = max(abs(b[0] - a[0]), abs(b[1] - a[1]))
    return [(round(a[0] + (b[0] - a[0]) * t / n), round(a[1] + (b[1] - a[1]) * t / n)) for t in range(n + 1)]
for a, b in (((22, 13), (28, 7)), ((22, 19), (28, 25)), ((22, 16), (27, 16))):
    s.on('fin', 'y', line(a, b))
# coral patches on the back only, as solid 2x2+ blocks
s.on('body', 'c', [(14, 11), (15, 11), (16, 11), (14, 12), (15, 12), (16, 12), (15, 13),
                   (19, 13), (20, 13), (19, 14), (20, 14)])
s.on('body', 'R', [(16, 13)])
# a soft white belly line and the eye
s.on('body', 'S', [(x, 20) for x in range(7, 18)])
s.put('e', [(5, 14)]); s.put('k', [(6, 14), (5, 15), (6, 15)])
s.outline()
# mouth and barbel attached to the outline
s.put('k', [(2, 17), (1, 18)])
s.save('items', 'fish_koi')
s.save('items', 'koi')
print('ok')
