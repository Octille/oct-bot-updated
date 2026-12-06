"""Cleanup pass for the big catch picture (run after any generator): removes loose single pixels (no opaque
neighbour, they read as debris at 80 px) and fills lone speckles (a pixel whose 4 neighbours share one other
colour). Sprites whose texture is their identity are left alone.
  python3 scripts/sprites/clean.py"""
import glob, os
ROOT = os.path.join(os.path.dirname(__file__), '..', '..', 'assets', 'sprites', 'items')
KEEP = {'dig_chart', 'golden_ticket', 'crop_pineapple', 'crop_goldpine', 'gem_opal', 'gem_fireopal', 'mat_ore', 'mat_ore_f', 'mat_ore_x', 'gem_starmetal', 'seed_kelp', 'seed_seagrapes', 'seed_coral', 'seed_oyster'}
def clean(rows):
    g = [list(r) for r in rows]
    h, w = len(g), len(g[0])
    at = lambda x, y: g[y][x] if 0 <= x < w and 0 <= y < h else '.'
    fixed = 0
    for y in range(h):
        for x in range(w):
            c = g[y][x]
            if c == '.': continue
            if all(at(x + dx, y + dy) == '.' for dx in (-1, 0, 1) for dy in (-1, 0, 1) if dx or dy):
                g[y][x] = '.'; fixed += 1; continue
            n4 = [at(x + 1, y), at(x - 1, y), at(x, y + 1), at(x, y - 1)]
            if c != 'k' and n4[0] not in '.k' and all(v == n4[0] for v in n4) and n4[0] != c:
                g[y][x] = n4[0]; fixed += 1
    return [''.join(r) for r in g], fixed
total = 0
for p in sorted(glob.glob(os.path.join(ROOT, '*.txt'))):
    name = os.path.basename(p)[:-4]
    if name in KEEP: continue
    lines = open(p).read().split('\n')
    head, rows = lines[0], [r for r in lines[1:] if r]
    new, n = clean(rows)
    if n:
        open(p, 'w').write(head + '\n' + '\n'.join(new) + '\n'); total += n
print('cleaned pixels', total)
