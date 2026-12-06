// Contact sheet: each sprite at 4×, at 48 px and 22 px (emoji sizes), on light and dark backgrounds.
// Usage: npx tsx scripts/sprites/sheet.ts <out.png> <sprite.txt...>
import { writeFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { colourCount, emojiPreview, loadSprite, spriteCanvas } from './lib';

const [out, ...files] = process.argv.slice(2);
const sprites = files.map(loadSprite);
const cell = Math.max(...sprites.map((s) => s.w * 4)) + 24;
const W = sprites.length * cell + 16;
const H = cell + 140;
const c = createCanvas(W, H);
const x = c.getContext('2d');
x.fillStyle = '#2b2740';
x.fillRect(0, 0, W, H);
x.fillStyle = '#e9e4d4';
x.fillRect(0, cell + 70, W, 70);
x.imageSmoothingEnabled = false;
sprites.forEach((s, i) => {
  const ox = 8 + i * cell;
  x.drawImage(spriteCanvas(s, 4), ox + (cell - s.w * 4) / 2, 8);
  x.fillStyle = '#ffffff';
  x.font = '13px sans-serif';
  x.fillText(`${s.name} · ${colourCount(s)} col`, ox + 4, cell + 20);
  // Emoji sizes, on Discord-dark and light
  x.drawImage(emojiPreview(s, 48), ox + 4, cell + 22);
  x.drawImage(emojiPreview(s, 22), ox + 60, cell + 34);
  x.drawImage(emojiPreview(s, 48), ox + 4, cell + 80);
  x.drawImage(emojiPreview(s, 22), ox + 60, cell + 92);
});
writeFileSync(out!, c.toBuffer('image/png'));
console.log('ok', sprites.map((s) => `${s.name}:${colourCount(s)}`).join(' '));
