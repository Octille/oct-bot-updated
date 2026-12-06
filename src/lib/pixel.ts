import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createCanvas, GlobalFonts, type Canvas, type SKRSContext2D } from '@napi-rs/canvas';

/**
 * Pixel art at runtime (docs/ART.md): the Oct 26 palette, sprites stored as text grids in
 * assets/sprites, nearest-neighbour drawing, 9-slice panels and pixel-snapped text. The game cards
 * (src/lib/pixelCards.ts) and the item art build (scripts/sprites/build-art.ts) both use it.
 */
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

export const SPRITES = join(__dirname, '..', '..', 'assets', 'sprites');
const FONTS = join(__dirname, '..', '..', 'assets', 'fonts');
let fontsReady = false;
export function pixelFonts(): void {
  if (fontsReady) return;
  GlobalFonts.registerFromPath(join(FONTS, 'PixelifySans.ttf'), 'Pixelify');
  GlobalFonts.registerFromPath(join(FONTS, 'Silkscreen-Regular.ttf'), 'Silk');
  fontsReady = true;
}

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
    for (const ch of r) if (ch !== '.' && !PALETTE[ch]) throw new Error(`${name}: off-palette key "${ch}"`);
  });
  return { name, w, h, rows };
}

const cache = new Map<string, Sprite | null>();
/** A sprite by its path under assets/sprites ("items/fish_koi"), or null if there's none. */
export function sprite(path: string): Sprite | null {
  if (!cache.has(path)) {
    try {
      cache.set(path, parseSprite(path, readFileSync(join(SPRITES, `${path}.txt`), 'utf8')));
    } catch {
      cache.set(path, null);
    }
  }
  return cache.get(path)!;
}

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

export function upscale(src: Canvas, scale: number): Canvas {
  const out = createCanvas(src.width * scale, src.height * scale);
  const o = out.getContext('2d');
  o.imageSmoothingEnabled = false;
  o.drawImage(src, 0, 0, out.width, out.height);
  return out;
}

/** Recolours a sprite key by key (shiny and wilted variants, silhouettes). */
export function remap(s: Sprite, map: Record<string, string>, suffix = ''): Sprite {
  return { ...s, name: s.name + suffix, rows: s.rows.map((r) => [...r].map((ch) => map[ch] ?? ch).join('')) };
}

/**
 * Shiny: every ramp swaps to another (purple and teal trade places, reds go gold, golds go coral,
 * greens go teal, woods go purple, greys go lavender), plus a sparkle in the top-right corner.
 */
export const SHINY: Record<string, string> = {
  p: 't', P: 'T', q: 'a', Q: 'A', t: 'p', T: 'P', a: 'q', A: 'Q',
  r: 'y', R: 'Y', c: 'Y', y: 'R', Y: 'c',
  g: 't', G: 'T', l: 'a', L: 'A',
  w: 'p', W: 'P', s: 'q', S: 'Q',
  n: 'p', N: 'q',
};
export function shiny(s: Sprite): Sprite {
  const out = remap(s, SHINY, '_s');
  const rows = out.rows.map((r) => [...r]);
  for (const [x, y] of [[28, 1], [27, 2], [29, 2], [28, 3], [28, 2]] as const) if (rows[y] && rows[y]![x] !== undefined) rows[y]![x] = 'e';
  return { ...out, rows: rows.map((r) => r.join('')) };
}
/** Wilted crops: greens and bright colours fade to browns. */
export const WILTED: Record<string, string> = {
  g: 'w', G: 'W', l: 's', L: 'S', R: 'W', c: 's', r: 'w', Y: 's', y: 'W', a: 's', A: 'S', T: 'W', t: 'w', P: 'W', q: 's', Q: 'S', p: 'w',
};
/** "Not found yet" in the collection book: a flat dark shape. */
export function silhouette(s: Sprite): Sprite {
  return { ...s, rows: s.rows.map((r) => r.replace(/[^.]/g, (ch) => (ch === 'k' ? 'k' : 'K'))) };
}

/** 9-slice: corners as drawn, edges and centre tiled (never stretched). */
export function nine(ctx: SKRSContext2D, sp: Sprite, x: number, y: number, w: number, h: number, c = 6): void {
  const cv = spriteCanvas(sp, 1);
  const part = (sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number) => {
    for (let yy = 0; yy < dh; yy += sh) for (let xx = 0; xx < dw; xx += sw) {
      const cw = Math.min(sw, dw - xx);
      const ch = Math.min(sh, dh - yy);
      ctx.drawImage(cv, sx, sy, cw, ch, dx + xx, dy + yy, cw, ch);
    }
  };
  const m = sp.w - 2 * c;
  part(0, 0, c, c, x, y, c, c); part(sp.w - c, 0, c, c, x + w - c, y, c, c);
  part(0, sp.h - c, c, c, x, y + h - c, c, c); part(sp.w - c, sp.h - c, c, c, x + w - c, y + h - c, c, c);
  part(c, 0, m, c, x + c, y, w - 2 * c, c); part(c, sp.h - c, m, c, x + c, y + h - c, w - 2 * c, c);
  part(0, c, c, m, x, y + c, c, h - 2 * c); part(sp.w - c, c, c, m, x + w - c, y + c, c, h - 2 * c);
  part(c, c, m, m, x + c, y + c, w - 2 * c, h - 2 * c);
}

/**
 * Hand-drawn digits for card labels (Silkscreen's digits snap unevenly at 8 px, and its 0 reads as O):
 * 5 rows tall like its capitals, 4 wide (the zero is dotted, 5 wide).
 */
const DIGITS: Record<string, string[]> = {
  '0': ['.###.', '#...#', '#.#.#', '#...#', '.###.'],
  '1': ['.#..', '##..', '.#..', '.#..', '###.'],
  '2': ['###.', '...#', '.##.', '#...', '####'],
  '3': ['###.', '...#', '.##.', '...#', '###.'],
  '4': ['#..#', '#..#', '####', '...#', '...#'],
  '5': ['####', '#...', '###.', '...#', '###.'],
  '6': ['.##.', '#...', '###.', '#..#', '.##.'],
  '7': ['####', '...#', '..#.', '.#..', '.#..'],
  '8': ['.##.', '#..#', '.##.', '#..#', '.##.'],
  '9': ['.##.', '#..#', '.###', '...#', '.##.'],
};
const digitAdvance = (ch: string) => DIGITS[ch]![0]!.length + 1;

function textRun(ctx: SKRSContext2D, s: string, x: number, y: number, font: string, colour: string, align: 'left' | 'center' | 'right', shadow?: string): void {
  const c = createCanvas(600, 40);
  const t = c.getContext('2d');
  t.font = font;
  t.fillStyle = '#ffffff';
  t.textBaseline = 'top';
  t.fillText(s, 2, 8);
  const w = Math.ceil(t.measureText(s).width) + 4;
  const img = t.getImageData(0, 0, 600, 40);
  const ox = align === 'center' ? x - Math.round(w / 2) : align === 'right' ? x - w : x;
  const draw = (dy: number, col: string) => {
    ctx.fillStyle = PALETTE[col] ?? col;
    for (let j = 0; j < 40; j++) for (let i = 0; i < 600; i++) if (img.data[(j * 600 + i) * 4 + 3]! >= 120) ctx.fillRect(ox + i - 2, y + j + dy - 8, 1, 1);
  };
  if (shadow) draw(1, shadow);
  draw(0, colour);
}

/** Text drawn at 1× and snapped (every pixel fully on or off). Silkscreen labels use the hand-drawn digits. */
export function pixelText(ctx: SKRSContext2D, s: string, x: number, y: number, font: string, colour: string, align: 'left' | 'center' | 'right' = 'left', shadow?: string): void {
  pixelFonts();
  if (!font.includes('Silk') || !/\d/.test(s)) return textRun(ctx, s, x, y, font, colour, align, shadow);
  const total = textWidth(s, font);
  let cx = align === 'center' ? x - Math.round(total / 2) : align === 'right' ? x - total : x;
  const m = createCanvas(10, 10).getContext('2d');
  m.font = font;
  for (const ch of s) {
    const glyph = DIGITS[ch];
    if (glyph) {
      for (const [dy, col] of (shadow ? [[1, shadow], [0, colour]] : [[0, colour]]) as [number, string][]) {
        ctx.fillStyle = PALETTE[col] ?? col;
        glyph.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] === '#') ctx.fillRect(cx + i + 1, y + j + 2 + dy, 1, 1); });
      }
      cx += digitAdvance(ch);
    } else {
      textRun(ctx, ch, cx, y, font, colour, 'left', shadow);
      cx += Math.round(m.measureText(ch).width);
    }
  }
}

export function textWidth(s: string, font: string): number {
  pixelFonts();
  const m = createCanvas(10, 10).getContext('2d');
  m.font = font;
  if (!font.includes('Silk')) return Math.ceil(m.measureText(s).width);
  return [...s].reduce((n, ch) => n + (DIGITS[ch] ? digitAdvance(ch) : Math.round(m.measureText(ch).width)), 0);
}
