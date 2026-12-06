// The UI icon set at 4x, and at 22 px (inline emoji size): grey variant on dark, brand variant on light.
import { readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createCanvas, GlobalFonts, type SKRSContext2D } from '@napi-rs/canvas';
import { loadSprite, PALETTE, type Sprite } from './lib';

GlobalFonts.registerFromPath(join(__dirname, '..', '..', 'assets', 'fonts', 'Silkscreen-Regular.ttf'), 'Silk');
const dir = join(__dirname, '..', '..', 'assets', 'sprites', 'icons');
const files = readdirSync(dir).filter((f) => f.endsWith('.txt')).sort();
function draw(x: SKRSContext2D, s: Sprite, ox: number, oy: number, px: number, hex?: string): void {
  // Scale to px×px (22 px uses smoothing, like Discord)
  const c = createCanvas(64, 64); const g = c.getContext('2d');
  s.rows.forEach((r, j) => [...r].forEach((ch, i) => { if (ch === '.') return; g.fillStyle = hex && ch === 'P' ? hex : PALETTE[ch]!; g.fillRect(i * 4, j * 4, 4, 4); }));
  x.imageSmoothingEnabled = px < 64; x.drawImage(c, ox, oy, px, px); x.imageSmoothingEnabled = false;
}
const cols = 10, CW = 168, CH = 112;
const c = createCanvas(cols * CW + 20, Math.ceil(files.length / cols) * CH + 50);
const x = c.getContext('2d');
x.fillStyle = '#26223a'; x.fillRect(0, 0, c.width, c.height);
x.fillStyle = '#EEF0F8'; x.font = '16px Silk'; x.fillText(`UI ICONS (${files.length}) · 4X · 22 PX GREY ON DARK · 22 PX BRAND ON LIGHT`, 12, 30);
files.forEach((f, i) => {
  const s = loadSprite(join(dir, f));
  const ox = 10 + (i % cols) * CW, oy = 44 + Math.floor(i / cols) * CH;
  draw(x, s, ox, oy, 64, '#9A9FE0');
  x.fillStyle = '#313338'; x.fillRect(ox + 72, oy, 40, 30); draw(x, s, ox + 81, oy + 4, 22, '#80848e');
  x.fillStyle = '#ffffff'; x.fillRect(ox + 72, oy + 34, 40, 30); draw(x, s, ox + 81, oy + 38, 22, '#7f83be');
  x.fillStyle = '#C6C9DC'; x.font = '8px Silk'; x.fillText(f.replace('.txt', '').toUpperCase(), ox, oy + 80);
});
writeFileSync(process.argv[2]!, c.toBuffer('image/png'));
console.log('ok', files.length);
