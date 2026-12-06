// Pixel pilot sheet (docs/ART.md): Oct, six items and a /garden card built only from sprites, 9-slice
// panels and pixel fonts, composed at 1× and scaled 4× with nearest-neighbour. Not used by the bot yet.
// Usage: npx tsx scripts/sprites/pilot.ts <sprites dir> <out.png>
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createCanvas, GlobalFonts, type Canvas, type SKRSContext2D } from '@napi-rs/canvas';
import { drawSprite, emojiPreview, loadSprite, PALETTE, upscale, type Sprite } from './lib';

const [dir, out] = process.argv.slice(2) as [string, string];
const S = (p: string) => loadSprite(join(dir, `${p}.txt`));
const fonts = join(__dirname, '..', '..', 'assets', 'fonts');
GlobalFonts.registerFromPath(join(fonts, 'PixelifySans.ttf'), 'Pixelify');
GlobalFonts.registerFromPath(join(fonts, 'Silkscreen-Regular.ttf'), 'Silk');

/** Text drawn at 1× and snapped: every pixel fully on (palette colour) or off. */
function text(ctx: SKRSContext2D, s: string, x: number, y: number, font: string, colour: string, align: 'left' | 'center' | 'right' = 'left', shadow?: string): void {
  const c = createCanvas(400, 40);
  const t = c.getContext('2d');
  t.font = font;
  t.fillStyle = '#ffffff';
  t.textBaseline = 'top';
  t.fillText(s, 2, 8);
  const w = Math.ceil(t.measureText(s).width) + 4;
  const img = t.getImageData(0, 0, 400, 40);
  const ox = align === 'center' ? x - Math.round(w / 2) : align === 'right' ? x - w : x;
  const draw = (dx: number, dy: number, col: string) => {
    ctx.fillStyle = PALETTE[col] ?? col;
    for (let j = 0; j < 40; j++) for (let i = 0; i < 400; i++) if (img.data[(j * 400 + i) * 4 + 3]! >= 120) ctx.fillRect(ox + i + dx - 2, y + j + dy - 8, 1, 1);
  };
  if (shadow) draw(0, 1, shadow);
  draw(0, 0, colour);
}

/** 9-slice: corners as drawn, edges and centre tiled (never stretched). */
function nine(ctx: SKRSContext2D, sp: Sprite, x: number, y: number, w: number, h: number, c = 6): void {
  const cv = createCanvas(sp.w, sp.h);
  drawSprite(cv.getContext('2d'), sp, 0, 0);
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

const centred = (ctx: SKRSContext2D, sp: Sprite, cx: number, cy: number) => drawSprite(ctx, sp, Math.round(cx - sp.w / 2), Math.round(cy - sp.h / 2));

/** The /garden card at 1×: the same data the live card shows (a small garden, tide pool locked). */
function gardenCard(): Canvas {
  const W = 262;
  const H = 182;
  const c = createCanvas(W, H);
  const x = c.getContext('2d');
  // Grass with sparse tufts (a flat colour and a 2-colour pattern, no gradient)
  x.fillStyle = PALETTE.G!;
  x.fillRect(0, 0, W, H);
  for (let ty = 2; ty < H; ty += 11) for (let tx = (ty * 7) % 13; tx < W; tx += 17) {
    x.fillStyle = PALETTE.l!; x.fillRect(tx, ty, 1, 1); x.fillRect(tx + 2, ty, 1, 1); x.fillRect(tx + 1, ty + 1, 1, 1);
    x.fillStyle = PALETTE.g!; x.fillRect(tx + 6, ty + 5, 1, 1);
  }
  // Header
  nine(x, S('ui/header'), 6, 6, W - 12, 24);
  text(x, 'Your garden', 14, 9, '13px Pixelify', 'e', 'left', 'k');
  nine(x, S('ui/header'), W - 82, 10, 70, 16);
  text(x, 'NEXT IN 12M', W - 47, 13, '8px Silk', 'Q', 'center');

  const bed = S('ui/bed');
  const BW = 54;
  const BH = 46;
  const col = (i: number) => 10 + i * (BW + 8);
  const label = (cx: number, y: number, name: string, sub: string, subCol: string) => {
    text(x, name.toUpperCase(), cx, y, '8px Silk', 'e', 'center', 'k');
    text(x, sub, cx, y + 9, '8px Silk', subCol, 'center', 'k');
  };
  const bar = (bx: number, by: number, w: number, p: number) => {
    x.fillStyle = PALETTE.k!; x.fillRect(bx, by, w, 4);
    x.fillStyle = PALETTE.K!; x.fillRect(bx + 1, by + 1, w - 2, 2);
    x.fillStyle = PALETTE.q!; x.fillRect(bx + 1, by + 1, Math.round((w - 2) * p), 2);
    x.fillStyle = PALETTE.Q!; x.fillRect(bx + 1, by + 1, Math.round((w - 2) * p), 1);
  };
  const y1 = 38;
  // Bed 1: ready (gold rim = glow, check badge, the crop's own sprite)
  x.fillStyle = PALETTE.Y!; x.fillRect(col(0) - 2, y1 - 2, BW + 4, BH + 4);
  x.fillStyle = PALETTE.y!; x.fillRect(col(0) - 1, y1 - 1, BW + 2, BH + 2);
  nine(x, bed, col(0), y1, BW, BH);
  centred(x, S('items/carrot'), col(0) + BW / 2, y1 + BH / 2);
  drawSprite(x, S('ui/check'), col(0) + 3, y1 + 3);
  label(col(0) + BW / 2, y1 + BH + 4, 'Carrot', 'READY', 'L');
  // Bed 2: leafy (past 60%): the crop's mini icon in the corner, water badge, progress bar
  nine(x, bed, col(1), y1, BW, BH);
  centred(x, S('garden/leafy'), col(1) + BW / 2, y1 + BH / 2 - 2);
  drawSprite(x, S('garden/carrot_mini'), col(1) + 4, y1 + 4);
  drawSprite(x, S('ui/drop'), col(1) + BW - 13, y1 + 4);
  bar(col(1) + 7, y1 + BH - 10, BW - 14, 0.78);
  label(col(1) + BW / 2, y1 + BH + 4, 'Carrot', '7M', 'N');
  // Bed 3: just planted
  nine(x, bed, col(2), y1, BW, BH);
  centred(x, S('garden/seed'), col(2) + BW / 2, y1 + BH / 2 - 2);
  bar(col(2) + 7, y1 + BH - 10, BW - 14, 0.1);
  label(col(2) + BW / 2, y1 + BH + 4, 'Garlic', '54M', 'N');
  // Row 2: only the next bed to unlock, then "+2 more beds later"
  const y2 = y1 + BH + 30;
  nine(x, S('ui/locked'), col(0), y2, BW, BH - 8);
  centred(x, S('ui/lock'), col(0) + BW / 2, y2 + (BH - 8) / 2);
  label(col(0) + BW / 2, y2 + BH - 4, 'Next bed', '25,000', 'q');
  text(x, '+2 MORE BEDS LATER', col(1) + 2, y2 + 14, '8px Silk', 'L', 'left', 'k');
  // Tide pool, locked: one tile
  const tx = col(3);
  nine(x, S('ui/sea'), tx - 4, y1 - 6, BW + 8, BH + 32);
  text(x, 'TIDE POOL', tx + BW / 2, y1 - 2, '8px Silk', 'A', 'center', 't');
  nine(x, S('ui/locked'), tx, y1 + 8, BW, BH - 8);
  centred(x, S('ui/lock'), tx + BW / 2, y1 + 8 + (BH - 8) / 2);
  text(x, 'FISHING 10', tx + BW / 2, y1 + BH + 6, '8px Silk', 'A', 'center', 't');
  return c;
}

// The sheet: everything at 4×, emoji-size previews under the items
const card = upscale(gardenCard(), 4);
const items = ['salmon', 'carrot', 'quartz', 'ruby', 'crate_common', 'koi'];
const names = ['Salmon', 'Carrot', 'Quartz', 'Ruby', 'Crate', 'Golden Koi'];
const head = createCanvas(card.width / 4, 22);
const h = head.getContext('2d');
h.fillStyle = PALETTE.k!; h.fillRect(0, 0, head.width, head.height);
text(h, 'OctBot pixel pilot', 6, 4, '13px Pixelify', 'e', 'left', 'p');
text(h, 'OCT 26 PALETTE', head.width - 6, 7, '8px Silk', 'q', 'right');
const top = upscale(head, 4);

const W = card.width + 48;
const octS = S('chars/oct');
const row1H = Math.max(octS.h * 4, 32 * 4 + 150) + 40;
const H = top.height + row1H + card.height + 72;
const c = createCanvas(W, H);
const x = c.getContext('2d');
x.imageSmoothingEnabled = false;
x.fillStyle = '#26223a'; x.fillRect(0, 0, W, H);
x.drawImage(top, 24, 16);
let y = top.height + 32;
// Oct
const octC = createCanvas(64, 64); drawSprite(octC.getContext('2d'), octS, 0, 0);
x.drawImage(upscale(octC, 4), 24, y);
const lab = createCanvas(80, 12); const lx = lab.getContext('2d');
text(lx, 'OCT', 40, 1, '8px Silk', 'q', 'center');
x.drawImage(upscale(lab, 4), 24 + 128 - 160, y + 64 * 4 + 4);
// Items at 4× with names, then 48 and 22 px previews on dark and light
const ix0 = 24 + 64 * 4 + 40;
const step = (W - ix0 - 24) / items.length;
items.forEach((id, i) => {
  const sp = S(`items/${id}`);
  const cx = ix0 + i * step;
  const ic = createCanvas(32, 32); drawSprite(ic.getContext('2d'), sp, 0, 0);
  x.drawImage(upscale(ic, 4), cx + (step - 128) / 2, y + 10);
  // Sheet labels at 2× (the card itself is all 4×)
  const n = createCanvas(Math.ceil(step / 2), 12); const nx = n.getContext('2d');
  text(nx, names[i]!.toUpperCase(), n.width / 2, 1, '8px Silk', 'e', 'center');
  x.drawImage(upscale(n, 2), cx, y + 156);
  x.fillStyle = '#313338'; x.fillRect(cx + 10, y + 212, step - 20, 60);
  x.drawImage(emojiPreview(sp, 48), cx + 24, y + 218);
  x.drawImage(emojiPreview(sp, 22), cx + 84, y + 231);
});
y += row1H;
x.drawImage(card, 24, y);
writeFileSync(out, c.toBuffer('image/png'));
console.log('ok', W, H);
