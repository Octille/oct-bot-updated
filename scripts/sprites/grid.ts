// Contact sheet in a grid: each sprite at 4×, its 12×12 corner icon (if any) at 4×, and 22 px emoji
// previews on Discord dark and light. Usage: npx tsx scripts/sprites/grid.ts <out.png> <title> <cols> <sprite.txt...>
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { emojiPreview, loadSprite, spriteCanvas } from './lib';

const [out, title, colsArg, ...files] = process.argv.slice(2) as [string, string, string, ...string[]];
GlobalFonts.registerFromPath(join(__dirname, '..', '..', 'assets', 'fonts', 'Silkscreen-Regular.ttf'), 'Silk');
const cols = Number(colsArg);
const CW = 200;
const CH = 196;
const rows = Math.ceil(files.length / cols);
const c = createCanvas(cols * CW + 32, rows * CH + 80);
const x = c.getContext('2d');
x.imageSmoothingEnabled = false;
x.fillStyle = '#26223a'; x.fillRect(0, 0, c.width, c.height);
x.fillStyle = '#EEF0F8'; x.font = '16px Silk'; x.fillText(title, 16, 34);
files.forEach((f, i) => {
  const s = loadSprite(f);
  const ox = 16 + (i % cols) * CW;
  const oy = 56 + Math.floor(i / cols) * CH;
  x.drawImage(spriteCanvas(s, 4), ox, oy);
  const miniPath = join(__dirname, '..', '..', 'assets', 'sprites', 'mini', `${s.name}.txt`);
  if (existsSync(miniPath)) x.drawImage(spriteCanvas(loadSprite(miniPath), 4), ox + 134, oy + 4);
  x.fillStyle = '#313338'; x.fillRect(ox + 134, oy + 60, 54, 30);
  x.drawImage(emojiPreview(s, 22), ox + 150, oy + 64);
  x.fillStyle = '#ffffff'; x.fillRect(ox + 134, oy + 94, 54, 30);
  x.drawImage(emojiPreview(s, 22), ox + 150, oy + 98);
  x.fillStyle = '#C6C9DC'; x.font = '8px Silk';
  x.fillText(s.name.replace(/^crop_/, '').toUpperCase(), ox, oy + 146);
});
writeFileSync(out, c.toBuffer('image/png'));
console.log('ok', files.length);
