import { createCanvas, type SKRSContext2D } from '@napi-rs/canvas';
import { drawSprite, nine, PALETTE, pixelText, remap, shiny as shinyOf, silhouette, sprite, textWidth, upscale, WILTED, type Sprite } from './pixel';

/**
 * The game cards in pixel art (docs/ART.md 0: game world = pixel art). Composed at 1× from sprites,
 * 9-slice panels and pixel fonts, then scaled up with nearest-neighbour. Discord shows embed images at
 * 400–800 px, so 2× keeps every pixel sharp.
 */
const OUT_SCALE = 2;

export type GardenBedState = 'empty' | 'seed' | 'sprout' | 'leafy' | 'ready' | 'giant' | 'wilted' | 'locked';
export interface GardenBed { state: GardenBedState; crop?: string; name: string; sub: string; progress?: number; watered?: boolean; ping?: boolean; giant?: string }
export interface GardenData { title: string; status: string; land: GardenBed[]; tide: GardenBed[] | null; tideLocked?: string; moreLater?: number }

const need = (path: string): Sprite => {
  const s = sprite(path);
  if (!s) throw new Error(`missing sprite ${path}`);
  return s;
};
const centred = (ctx: SKRSContext2D, s: Sprite, cx: number, cy: number) => drawSprite(ctx, s, Math.round(cx - s.w / 2), Math.round(cy - s.h / 2));

/** Splits a label into lines that fit `max` px (by words). */
function wrap(text: string, font: string, max: number): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (textWidth(next, font) <= max || !cur) cur = next;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  return lines;
}

/** A tiny bell badge (a ping is set). */
const BELL: Sprite = { name: 'bell', w: 9, h: 9, rows: ['...kkk...', '..kYYYk..', '.kYYYYYk.', '.kYYYYYk.', '.kYYYYYk.', 'kYYYYYYYk', 'kkkkkkkkk', '...kyk...', '....k....'] };

export function pixelGardenCard(d: GardenData): Buffer {
  const BW = 54;
  const BH = 50;
  const GAP = 8;
  type Tile = { bed: GardenBed; tide: boolean; extra?: string[] };
  const tiles: Tile[] = d.land.map((bed) => ({ bed, tide: false }));
  const lockedIdx = tiles.findIndex((t) => t.bed.state === 'locked');
  if (lockedIdx >= 0 && d.moreLater) tiles[lockedIdx]!.extra = [`+${d.moreLater} MORE`, 'LATER'];
  if (d.tide) tiles.push(...d.tide.map((bed) => ({ bed, tide: true })));
  else tiles.push({ bed: { state: 'locked', name: 'Tide pool', sub: (d.tideLocked ?? '').replace(/^Unlocks at /i, '') }, tide: true });

  const font = '8px Silk';
  // Silkscreen has no ₪ glyph; on the card a number under "Next bed" reads as the price
  const clean = (t: string) => t.replace(/₪\s?/g, '').toUpperCase();
  const labelOf = (t: Tile) => [
    ...wrap(clean(t.bed.name), font, BW).map((l) => [l, 'e'] as [string, string]),
    ...(t.bed.sub ? wrap(clean(t.bed.sub), font, BW).map((l) => [l, t.bed.state === 'ready' || t.bed.state === 'giant' ? 'L' : t.bed.state === 'wilted' ? 's' : t.bed.state === 'locked' ? 'q' : 'Q'] as [string, string]) : []),
    ...(t.extra ?? []).map((l) => [l, 'Q'] as [string, string]),
  ];
  const cols = Math.min(5, Math.max(4, tiles.length));
  const rows: Tile[][] = [];
  for (let i = 0; i < tiles.length; i += cols) rows.push(tiles.slice(i, i + cols));
  const rowH = rows.map((r) => BH + 6 + Math.max(...r.map((t) => labelOf(t).length)) * 9 + 6);
  const W = 8 + cols * (BW + GAP);
  const H = 38 + rowH.reduce((a, b) => a + b, 0) + 2;
  const c = createCanvas(W, H);
  const x = c.getContext('2d');

  // Grass with sparse tufts
  x.fillStyle = PALETTE.G!;
  x.fillRect(0, 0, W, H);
  for (let ty = 2; ty < H; ty += 11) for (let tx = (ty * 7) % 13; tx < W; tx += 17) {
    x.fillStyle = PALETTE.l!; x.fillRect(tx, ty, 1, 1); x.fillRect(tx + 2, ty, 1, 1); x.fillRect(tx + 1, ty + 1, 1, 1);
    x.fillStyle = PALETTE.g!; x.fillRect(tx + 6, ty + 5, 1, 1);
  }
  // Header and status pill
  const header = need('ui/header');
  nine(x, header, 6, 6, W - 12, 24);
  pixelText(x, d.title, 14, 9, '13px Pixelify', 'e', 'left', 'k');
  const status = d.status.toUpperCase();
  const pw = textWidth(status, font) + 14;
  nine(x, header, W - 12 - pw, 10, pw, 16);
  pixelText(x, status, W - 12 - pw / 2, 13, font, 'Q', 'center');

  const bar = (bx: number, by: number, w: number, p: number, fill = 'q', hi = 'Q') => {
    x.fillStyle = PALETTE.k!; x.fillRect(bx, by, w, 4);
    x.fillStyle = PALETTE.K!; x.fillRect(bx + 1, by + 1, w - 2, 2);
    x.fillStyle = PALETTE[fill]!; x.fillRect(bx + 1, by + 1, Math.round((w - 2) * p), 2);
    x.fillStyle = PALETTE[hi]!; x.fillRect(bx + 1, by + 1, Math.round((w - 2) * p), 1);
  };

  let y = 38;
  rows.forEach((r, ri) => {
    r.forEach((t, ci) => {
      const bx = 8 + ci * (BW + GAP);
      const b = t.bed;
      const mid = bx + BW / 2;
      const ready = b.state === 'ready' || b.state === 'giant';
      if (ready) {
        x.fillStyle = PALETTE.Y!; x.fillRect(bx - 2, y - 2, BW + 4, BH + 4);
        x.fillStyle = PALETTE.y!; x.fillRect(bx - 1, y - 1, BW + 2, BH + 2);
      }
      nine(x, need(b.state === 'locked' ? 'ui/locked' : t.tide ? 'ui/sea' : 'ui/bed'), bx, y, BW, BH);
      const crop = b.crop ? sprite(`items/${b.crop}`) : null;
      if (b.state === 'locked') centred(x, need('ui/lock'), mid, y + BH / 2);
      else if (b.state === 'seed') drawSprite(x, need(t.tide ? 'garden/tide_sprout' : 'garden/seed'), mid - 16, y + 4);
      else if (b.state === 'sprout') drawSprite(x, need(t.tide ? 'garden/tide_sprout' : 'garden/sprout'), mid - 16, y + 4);
      else if (b.state === 'leafy') drawSprite(x, need(t.tide ? 'garden/tide_leafy' : 'garden/leafy'), mid - 16, y + 4);
      else if ((ready || b.state === 'wilted') && crop) centred(x, b.state === 'wilted' ? remap(crop, WILTED) : crop, mid, y + BH / 2);
      // Badges: ready check, the crop's corner icon from 60% grown, water drop, ping bell
      if (ready) drawSprite(x, need('ui/check'), bx + 4, y + 4);
      // The crop's small icon at every growth stage, so beds that look alike still say what's growing
      if ((b.state === 'seed' || b.state === 'sprout' || b.state === 'leafy') && b.crop) { const m = sprite(`mini/${b.crop}`); if (m) drawSprite(x, m, bx + 4, y + 4); }
      let badgeX = bx + BW - 13;
      if (b.watered && !ready) { drawSprite(x, need('ui/drop'), badgeX, y + 4); badgeX -= 10; }
      if (b.ping && !ready) drawSprite(x, BELL, badgeX, y + 4);
      if (b.progress !== undefined && !ready && b.state !== 'wilted' && b.state !== 'locked') bar(bx + 7, y + BH - 9, BW - 14, b.progress);
      if (b.state === 'giant' && b.giant) pixelText(x, 'GIANT', mid, y + BH - 12, font, 'Y', 'center', 'k');
      labelOf(t).forEach(([l, col], i) => pixelText(x, l, mid, y + BH + 4 + i * 9, font, col, 'center', 'k'));
    });
    y += rowH[ri]!;
  });
  return upscale(c, OUT_SCALE).toBuffer('image/png');
}

export interface BookPage { title: string; items: readonly string[]; found: ReadonlySet<string>; shiny: ReadonlySet<string>; foundCount: number; total: number; shinyCount?: number; part?: string }

/** A collection book page: a parchment grid, found items in colour (shiny ones shiny), missing ones as silhouettes. */
export function pixelBookPage(d: BookPage): Buffer {
  const cell = 40;
  const cols = 5;
  const rows = Math.max(1, Math.ceil(d.items.length / cols));
  const W = cols * cell + 16;
  const H = rows * cell + 46;
  const c = createCanvas(W, H);
  const x = c.getContext('2d');
  x.fillStyle = PALETTE.S!; x.fillRect(0, 0, W, H);
  nine(x, need('ui/header'), 0, 0, W, 26);
  x.fillStyle = PALETTE.k!; x.fillRect(0, H - 1, W, 1); x.fillRect(0, 0, 1, H); x.fillRect(W - 1, 0, 1, H);
  pixelText(x, d.part ? `${d.title} ${d.part}` : d.title, 8, 5, '13px Pixelify', 'e', 'left', 'k');
  pixelText(x, `${d.foundCount}/${d.total}${d.shinyCount ? ` +${d.shinyCount}` : ''}`, W - 8, 9, '8px Silk', 'Q', 'right');
  // progress line under the header
  x.fillStyle = PALETTE.s!; x.fillRect(4, 29, W - 8, 3);
  x.fillStyle = PALETTE.y!; x.fillRect(4, 29, Math.round((W - 8) * (d.foundCount / Math.max(1, d.total))), 3);
  d.items.forEach((id, k) => {
    const s = sprite(`items/${id.replace(/_s$/, '')}`);
    const gx = 8 + (k % cols) * cell + 4;
    const gy = 36 + Math.floor(k / cols) * cell + 4;
    x.fillStyle = PALETTE.s!; x.fillRect(gx - 2, gy - 2, 36, 36);
    if (!s) return;
    if (d.shiny.has(id)) drawSprite(x, shinyOf(s), gx, gy);
    else if (d.found.has(id)) drawSprite(x, s, gx, gy);
    else drawSprite(x, silhouette(s), gx, gy);   // dark navy on tan: clear on any theme
  });
  return upscale(c, OUT_SCALE).toBuffer('image/png');
}
