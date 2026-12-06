// Corner icons (12×12) from a 32×32 sprite: crop to the art, pick each cell's main colour (outline pixels
// count as filled but never win), then a fresh 1 px outline. Hand-draw only the ones that don't read.
// Usage: npx tsx scripts/sprites/mini.ts <out dir> <sprite.txt...>
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadSprite, type Sprite } from './lib';

export function mini(s: Sprite, size = 12): string[] {
  let x0 = s.w, y0 = s.h, x1 = -1, y1 = -1;
  s.rows.forEach((r, y) => [...r].forEach((ch, x) => { if (ch !== '.') { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } }));
  const inner = size - 2;
  const span = Math.max(x1 - x0 + 1, y1 - y0 + 1);
  const ox = x0 - (span - (x1 - x0 + 1)) / 2;
  const oy = y0 - (span - (y1 - y0 + 1)) / 2;
  const cell = span / inner;
  const g: string[][] = Array.from({ length: size }, () => Array(size).fill('.'));
  for (let ty = 0; ty < inner; ty++) for (let tx = 0; tx < inner; tx++) {
    const count = new Map<string, number>();
    let filled = 0, total = 0;
    for (let sy = Math.floor(oy + ty * cell); sy < Math.ceil(oy + (ty + 1) * cell); sy++) {
      for (let sx = Math.floor(ox + tx * cell); sx < Math.ceil(ox + (tx + 1) * cell); sx++) {
        total++;
        const ch = s.rows[sy]?.[sx] ?? '.';
        if (ch === '.') continue;
        filled++;
        if (ch !== 'k') count.set(ch, (count.get(ch) ?? 0) + 1);
      }
    }
    if (!total || filled / total < 0.5 || !count.size) continue;
    g[ty + 1]![tx + 1] = [...count].sort((a, b) => b[1] - a[1])[0]![0];
  }
  // Outline
  const add: [number, number][] = [];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    if (g[y]![x] !== '.') continue;
    if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => { const c = g[y + dy!]?.[x + dx!]; return c && c !== '.' && c !== 'k'; })) add.push([x, y]);
  }
  for (const [x, y] of add) g[y]![x] = 'k';
  return g.map((r) => r.join(''));
}

if (require.main === module) {
  const [out, ...files] = process.argv.slice(2);
  mkdirSync(out!, { recursive: true });
  for (const f of files) {
    const s = loadSprite(f);
    writeFileSync(join(out!, `${s.name}.txt`), `12x12\n${mini(s).join('\n')}\n`);
  }
  console.log('ok', files.length);
}
