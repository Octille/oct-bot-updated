"""Authoring helpers for 32x32 sprites (docs/ART.md): layered shapes, top-left lighting per layer, ink
outline, then hand details (dots, lines, glints). Output is a text grid in assets/sprites; every sprite is
reviewed at 4x and at 22 px before it ships."""
import math, os

ROOT = os.path.join(os.path.dirname(__file__), '..', '..', 'assets', 'sprites')

class Sprite:
    def __init__(self, n=32):
        self.n = n
        self.g = [['.'] * n for _ in range(n)]
        self.own = [[None] * n for _ in range(n)]
        self.ramps = {}

    def _set(self, tag, test):
        for y in range(self.n):
            for x in range(self.n):
                if test(x + .5, y + .5): self.own[y][x] = tag

    def ell(self, tag, cx, cy, rx, ry, ang=0):
        a = math.radians(ang); ca, sa = math.cos(a), math.sin(a)
        def t(x, y):
            dx, dy = x - cx, y - cy
            u = dx * ca + dy * sa; v = -dx * sa + dy * ca
            return (u / rx) ** 2 + (v / ry) ** 2 <= 1
        self._set(tag, t); return self

    def circ(self, tag, cx, cy, r): return self.ell(tag, cx, cy, r, r)

    def poly(self, tag, pts):
        def t(x, y):
            ins = False
            for i in range(len(pts)):
                x1, y1 = pts[i]; x2, y2 = pts[(i + 1) % len(pts)]
                if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1: ins = not ins
            return ins
        self._set(tag, t); return self

    def stroke(self, tag, pts, r0, r1=None, steps=80):
        """A curve through pts (quadratic segments via midpoints), radius r0 -> r1."""
        r1 = r0 if r1 is None else r1
        path = []
        if len(pts) == 2: path = [pts[0], pts[1]]
        else:
            path = [pts[0]]
            for i in range(1, len(pts) - 1):
                a, b, c = pts[i - 1], pts[i], pts[i + 1]
                m0 = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) if i > 1 else a
                m1 = ((b[0] + c[0]) / 2, (b[1] + c[1]) / 2) if i < len(pts) - 2 else c
                for k in range(1, 21):
                    t = k / 20
                    path.append(((1-t)**2*m0[0] + 2*(1-t)*t*b[0] + t*t*m1[0], (1-t)**2*m0[1] + 2*(1-t)*t*b[1] + t*t*m1[1]))
        L = [0]
        for i in range(1, len(path)): L.append(L[-1] + math.dist(path[i - 1], path[i]))
        total = L[-1] or 1
        for i in range(len(path) - 1):
            p, q = path[i], path[i + 1]
            for k in range(8):
                t = k / 8
                x, y = p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t
                r = r0 + (r1 - r0) * ((L[i] + (L[i + 1] - L[i]) * t) / total)
                self.circ(tag, x, y, r)
        return self

    def clear(self, test):
        for y in range(self.n):
            for x in range(self.n):
                if test(x + .5, y + .5): self.own[y][x] = None
        return self

    def ramp(self, tag, dark, mid, light):
        self.ramps[tag] = (dark, mid, light); return self

    def render(self):
        n = self.n
        for y in range(n):
            for x in range(n):
                t = self.own[y][x]
                if t is None: continue
                dark, mid, light = self.ramps.get(t, ('k', 'n', 'N'))
                same = lambda dx, dy: 0 <= x + dx < n and 0 <= y + dy < n and self.own[y + dy][x + dx] == t
                if not same(0, -1) or not same(-1, 0): self.g[y][x] = light
                elif not same(0, 1) or not same(1, 0): self.g[y][x] = dark
                else: self.g[y][x] = mid
        return self

    def put(self, ch, pts):
        for x, y in pts:
            if 0 <= x < self.n and 0 <= y < self.n: self.g[y][x] = ch
        return self

    def on(self, tag, ch, pts):
        """Put only where that layer is."""
        for x, y in pts:
            if 0 <= x < self.n and 0 <= y < self.n and self.own[y][x] == tag: self.g[y][x] = ch
        return self

    def where(self, tag):
        return [(x, y) for y in range(self.n) for x in range(self.n) if self.own[y][x] == tag]

    def outline(self):
        n = self.n
        add = [(x, y) for y in range(n) for x in range(n) if self.g[y][x] == '.' and any(0 <= x + dx < n and 0 <= y + dy < n and self.g[y + dy][x + dx] not in '.k' for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)))]
        for x, y in add: self.g[y][x] = 'k'
        return self

    def save(self, sub, name):
        os.makedirs(os.path.join(ROOT, sub), exist_ok=True)
        with open(os.path.join(ROOT, sub, name + '.txt'), 'w') as f:
            f.write(f'{self.n}x{self.n}\n' + '\n'.join(''.join(r) for r in self.g) + '\n')
