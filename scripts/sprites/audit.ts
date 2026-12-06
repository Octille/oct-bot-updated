// Catch-picture audit: every Epic+ sprite at the size Discord shows the catch thumbnail (80 px, smoothed),
// with counts of loose pixels (no opaque neighbour) and speckles (a lone pixel whose 4 neighbours share
// another colour). Usage: npx tsx scripts/sprites/audit.ts <out.png>
import { writeFileSync } from 'node:fs';
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { join } from 'node:path';
import { items } from '../../src/content/items';
import { sprite, spriteCanvas, type Sprite } from '../../src/lib/pixel';

GlobalFonts.registerFromPath(join(__dirname, '..', '..', 'assets', 'fonts', 'Silkscreen-Regular.ttf'), 'Silk');
export function flaws(s: Sprite) {
  const at = (x: number, y: number) => s.rows[y]?.[x] ?? '.';
  let loose = 0, speck = 0;
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
    const c = at(x, y);
    if (c === '.') continue;
    const n8 = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,-1],[1,-1],[-1,1]].filter(([dx, dy]) => at(x + dx!, y + dy!) !== '.').length;
    if (n8 === 0) loose++;
    const n4 = [[1,0],[-1,0],[0,1],[0,-1]].map(([dx, dy]) => at(x + dx!, y + dy!));
    if (c !== 'k' && n4.every((v) => v !== '.' && v !== 'k' && v === n4[0]) && n4[0] !== c) speck++;
  }
  return { loose, speck };
}
if (require.main === module) {
  const list = items.filter((i) => !i.id.endsWith('_s') && ['epic', 'legendary', 'mythic'].includes(i.rarity));
  const cols = 10, CW = 150, CH = 150;
  const c = createCanvas(cols * CW + 20, Math.ceil(list.length / cols) * CH + 50);
  const x = c.getContext('2d');
  x.fillStyle = '#2b2d31'; x.fillRect(0, 0, c.width, c.height);
  x.fillStyle = '#EEF0F8'; x.font = '16px Silk'; x.fillText(`EPIC+ SPRITES AT CATCH-THUMBNAIL SIZE (80 PX) · ${list.length}`, 12, 30);
  const report: string[] = [];
  list.forEach((it, i) => {
    const s = sprite(`items/${it.id}`)!;
    const ox = 10 + (i % cols) * CW, oy = 44 + Math.floor(i / cols) * CH;
    x.imageSmoothingEnabled = true; x.drawImage(spriteCanvas(s, 8), ox + 30, oy, 80, 80);
    const f = flaws(s);
    if (f.loose + f.speck) report.push(`${it.id}: loose ${f.loose}, speckles ${f.speck}`);
    x.fillStyle = f.loose + f.speck > 2 ? '#F2876A' : '#C6C9DC'; x.font = '8px Silk';
    x.fillText(it.id.toUpperCase().slice(0, 18), ox, oy + 96);
    x.fillText(`L${f.loose} S${f.speck}`, ox, oy + 108);
  });
  writeFileSync(process.argv[2]!, c.toBuffer('image/png'));
  console.log(report.join('\n'));
}
