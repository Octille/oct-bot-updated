// Pixel art pipeline (docs/ART.md): sprites are text grids in assets/sprites, one character per pixel,
// keys from the Oct 26 palette. Rendered with nearest-neighbour scaling only.
import { readFileSync } from 'node:fs';
import { createCanvas, type Canvas, type SKRSContext2D } from '@napi-rs/canvas';

export const PALETTE: Record<string, string> = {
  k: '#1E1A2E', K: '#3A3552',
  p: '#3D3F7A', P: '#6066AE', q: '#9A9FE0', Q: '#D3D5F6',
  w: '#6B4128', W: '#A8693A', s: '#E0AD68', S: '#F6E2B3',
  t: '#163F52', T: '#1F7480', a: '#3BB7A8', A: '#A2E8D6',
  g: '#22472F', G: '#3C7F42', l: '#77BE55', L: '#C6E78C',
  r: '#6E2235', R: '#C0424B', c: '#F2876A',
  y: '#C98A26', Y: '#FFD95E',
  n: '#565B70', N: '#999FB4', e: '#EEF0F8',
};

export interface Sprite { name: string; w: number; h: number; rows: string[] }

/** Reads `WxH` then the grid; fails on a wrong size or an off-palette key. */
export function parseSprite(name: string, text: string): Sprite {
  const lines = text.replace(/\r/g, '').split('\n').filter((l) => l.length && !l.startsWith('#'));
  const m = /^(\d+)x(\d+)$/.exec(lines[0] ?? '');
  if (!m) throw new Error(`${name}: first line must be WxH`);
  const w = Number(m[1]);
  const h = Number(m[2]);
  const rows = lines.slice(1);
  if (rows.length !== h) throw new Error(`${name}: ${rows.length} rows, expected ${h}`);
  rows.forEach((r, y) => {
    if (r.length !== w) throw new Error(`${name}: row ${y} is ${r.length} wide, expected ${w}`);
    for (const ch of r) if (ch !== '.' && !PALETTE[ch]) throw new Error(`${name}: row ${y} has off-palette key "${ch}"`);
  });
  return { name, w, h, rows };
}

export function loadSprite(path: string): Sprite {
  return parseSprite(path.split('/').pop()!.replace(/\.txt$/, ''), readFileSync(path, 'utf8'));
}

/** Draws a sprite at integer scale (each pixel a scale×scale square). */
export function drawSprite(ctx: SKRSContext2D, s: Sprite, x: number, y: number, scale = 1): void {
  s.rows.forEach((r, j) => {
    for (let i = 0; i < r.length; i++) {
      const ch = r[i]!;
      if (ch === '.') continue;
      ctx.fillStyle = PALETTE[ch]!;
      ctx.fillRect(x + i * scale, y + j * scale, scale, scale);
    }
  });
}

export function spriteCanvas(s: Sprite, scale: number): Canvas {
  const c = createCanvas(s.w * scale, s.h * scale);
  drawSprite(c.getContext('2d'), s, 0, 0, scale);
  return c;
}

/** Nearest-neighbour upscale of a whole canvas. */
export function upscale(src: Canvas, scale: number): Canvas {
  const out = createCanvas(src.width * scale, src.height * scale);
  const o = out.getContext('2d');
  o.imageSmoothingEnabled = false;
  o.drawImage(src, 0, 0, out.width, out.height);
  return out;
}

/** Downscale (smoothed, like Discord does) to see how a sprite reads as a 22 or 48 px emoji. */
export function emojiPreview(s: Sprite, px: number): Canvas {
  const big = spriteCanvas(s, 4);
  const out = createCanvas(px, px);
  const o = out.getContext('2d');
  o.imageSmoothingEnabled = true;
  o.drawImage(big, 0, 0, px, px);
  return out;
}

/** Colours used (for the "too noisy" check). */
export function colourCount(s: Sprite): number {
  return new Set(s.rows.join('').replace(/\./g, '')).size;
}
