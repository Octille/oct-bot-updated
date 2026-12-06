import { createCanvas, type SKRSContext2D } from '@napi-rs/canvas';
import { drawSprite, nine, PALETTE, pixelText, sprite, textWidth, upscale, type Sprite } from './pixel';

/**
 * Oct's Island (RPG Phase 1, docs/ART.md 0: game world = pixel art): the /map card. Painted at 1× as a grid
 * of palette keys (sea, island, the four regions and their landmarks), then numbered pins for the 20 areas
 * (1–5 per region, matching the list under the card), clouds with the unlock level over locked ones, a red
 * marker on the area you last went to, and the adventurer level in the header. Scaled 2× like the garden.
 */
export type RegionId = 'fish' | 'mine' | 'hunt' | 'dig';
export interface MapAreaState { tier: number; /** null = open; otherwise the skill level it needs ('' when only a tool is missing). */ locked: string | null }
export interface MapData {
  town: string;
  adventurerLevel: number;
  regions: Record<RegionId, MapAreaState[]>;
  here?: { region: RegionId; tier: number };
}

const W = 336;
const TOP = 34;           // header height
const MH = 202;           // map height
const H = TOP + MH;
const CX = 172;
const CY = TOP + 100;

/** Where each area sits (1× map pixels) and the region it belongs to. */
export const AREA_AT: Record<RegionId, [number, number][]> = {
  fish: [[82, 152], [118, 116], [44, 148], [24, 96], [24, 214]],        // Pond, River, Reef, Deep Sea, Abyss
  mine: [[146, 92], [192, 70], [118, 78], [232, 76], [168, 54]],         // Quarry, Copper Caves, Crystal Grotto, Magma Depths, Void Rift
  hunt: [[218, 128], [240, 108], [264, 100], [254, 166], [288, 146]],     // Meadow, Forest, Tundra, Jungle, Badlands
  dig: [[150, 214], [196, 188], [236, 202], [104, 194], [196, 228]],     // Beach, Old Town, Desert Ruins, Glacier, Sunken City
};
/** Pin colour per region (palette key); the list under the card uses the same colours as dots (REGION_HEX). */
const PIN: Record<RegionId, string> = { fish: 'a', mine: 'N', hunt: 'l', dig: 'y' };
export const REGION_HEX: Record<RegionId, string> = { fish: PALETTE.a!, mine: PALETTE.N!, hunt: PALETTE.l!, dig: PALETTE.y! };
const LABEL: Record<RegionId, [string, number, number]> = {
  fish: ['COAST', 66, 104], mine: ['CAVES', 162, 106], hunt: ['WILDS', 246, 140], dig: ['RUINS', 162, 192],
};

// ---- a tiny grid painter
type Grid = string[][];
const grid = (): Grid => Array.from({ length: H }, () => Array<string>(W).fill('.'));
const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H;
function ell(g: Grid, cx: number, cy: number, rx: number, ry: number, ch: string, only?: (c: string) => boolean): void {
  for (let y = Math.floor(cy - ry); y <= cy + ry; y++) for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
    if (!inside(x, y) || ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 > 1) continue;
    if (!only || only(g[y]![x]!)) g[y]![x] = ch;
  }
}
function put(g: Grid, pts: [number, number][], ch: string): void { for (const [x, y] of pts) if (inside(x, y)) g[y]![x] = ch; }
/** A mountain: light left face, dark right face, optional cap, ink outline at the base. */
function mountain(g: Grid, cx: number, base: number, h: number, cap = 'e', left = 'N', right = 'n'): void {
  for (let j = 0; j < h; j++) {
    const half = Math.round((j / h) * h * 0.9);
    const y = base - h + j;
    for (let x = cx - half; x <= cx + half; x++) {
      if (!inside(x, y)) continue;
      const edge = x === cx - half || x === cx + half;
      g[y]![x] = edge ? 'k' : j < h * 0.3 && cap ? cap : x < cx ? left : right;
    }
  }
}
function tree(g: Grid, x: number, y: number, leaf = ['g', 'G', 'l']): void {
  put(g, [[x, y + 3], [x, y + 4]], 'w');
  ell(g, x + 0.5, y + 1, 2.6, 2.4, leaf[1]!);
  put(g, [[x - 1, y], [x, y - 1]], leaf[2]!);
  put(g, [[x + 1, y + 2], [x + 2, y + 1]], leaf[0]!);
}
function house(g: Grid, x: number, y: number, roof = 'R'): void {
  for (let j = 0; j < 4; j++) for (let i = -j; i <= 6 + j - 3; i++) put(g, [[x + 2 + i, y + j]], j === 0 ? 'r' : roof);
  for (let j = 4; j < 9; j++) for (let i = 0; i < 7; i++) put(g, [[x + i, y + j]], i === 0 || i === 6 || j === 8 ? 'k' : 'S');
  put(g, [[x + 3, y + 6], [x + 3, y + 7]], 'w');
  put(g, [[x + 1, y + 5], [x + 5, y + 5]], 'a');
}

/** Deterministic wobble for coastlines and borders. */
const wob = (a: number, k: number[]) => k.reduce((s, v, i) => s + v * Math.sin(a * (i * 2 + 3) + i * 1.7), 0);

function paint(): { g: Grid; region: string[][] } {
  const g = grid();
  const region: string[][] = Array.from({ length: H }, () => Array<string>(W).fill(''));
  // island mask
  const land = (x: number, y: number) => {
    const dx = (x - CX) / 120;
    const dy = (y - CY) / 80;
    const a = Math.atan2(dy, dx);
    return Math.hypot(dx, dy) <= 1 + wob(a, [0.07, 0.05, 0.035]);
  };
  // distance to land (for shallows and foam), small BFS
  const dist: number[][] = Array.from({ length: H }, () => Array<number>(W).fill(99));
  const q: [number, number][] = [];
  for (let y = TOP; y < H; y++) for (let x = 0; x < W; x++) if (land(x, y)) { dist[y]![x] = 0; q.push([x, y]); }
  for (let i = 0; i < q.length; i++) {
    const [x, y] = q[i]!;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx; const ny = y + dy;
      if (nx < 0 || ny < TOP || nx >= W || ny >= H || dist[ny]![nx]! <= dist[y]![x]! + 1) continue;
      dist[ny]![nx] = dist[y]![x]! + 1;
      if (dist[ny]![nx]! < 8) q.push([nx, ny]);
    }
  }
  // regions: nearest seed, with wobbly borders
  const seeds: [string, number, number][] = [['fish', 96, 140], ['mine', 172, 80], ['hunt', 256, 124], ['dig', 170, 200]];
  const regionAt = (x: number, y: number) => {
    let best = ''; let bd = 1e9;
    for (const [r, sx, sy] of seeds) {
      const d = Math.hypot(x - sx, (y - sy) * 1.25) + 9 * Math.sin(x * 0.09 + y * 0.05 + sx) + 6 * Math.sin(y * 0.13 - x * 0.04 + sy) + 3 * Math.sin(x * 0.31 + y * 0.27);
      if (d < bd) { bd = d; best = r; }
    }
    return best;
  };
  const base: Record<string, string> = { fish: 'l', mine: 'N', hunt: 'G', dig: 's' };
  for (let y = TOP; y < H; y++) for (let x = 0; x < W; x++) {
    const d = dist[y]![x]!;
    if (d === 0) {
      const r = regionAt(x, y);
      region[y]![x] = r;
      // the shore is sand; land inside takes the region's colour
      const shore = [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2]].some(([dx, dy]) => inside(x + dx!, y + dy!) && dist[y + dy!]![x + dx!]! > 0);
      g[y]![x] = shore ? 'S' : base[r]!;
      // sparse texture
      if (!shore && (((x * 73856093) ^ (y * 19349663)) >>> 0) % 41 === 0) g[y]![x] = r === 'fish' ? 'L' : r === 'mine' ? 'n' : r === 'hunt' ? 'l' : 'W';
    } else if (d === 1) g[y]![x] = 'k';
    else if (d <= 3) g[y]![x] = 'a';
    else if (d <= 7) g[y]![x] = 'T';
    else g[y]![x] = (x * 5 + y * 11) % 47 === 0 ? 'T' : 't';
  }
  // waves
  for (let y = TOP + 6; y < H; y += 13) for (let x = (y * 7) % 23; x < W; x += 31) {
    if (g[y]![x] === 't' && g[y]![x + 1] === 't' && g[y]![x + 2] === 't') put(g, [[x, y], [x + 1, y - 1], [x + 2, y]], 'T');
  }
  // ---- Coast: pond and a river from the mountains to the west shore
  ell(g, 82, 152, 7, 4.5, 'a'); ell(g, 82, 151, 4, 2, 'A');
  for (let t = 0; t <= 1; t += 0.004) {
    const x = 150 - t * 96 + 6 * Math.sin(t * 9);
    const y = 96 + t * 66 + 5 * Math.sin(t * 7 + 1);
    if (inside(Math.round(x), Math.round(y)) && g[Math.round(y)]![Math.round(x)] !== 't') { ell(g, x, y, 1.4, 1.4, 'a', (c) => c !== 'k' && c !== 't' && c !== 'T'); }
  }
  // reef: coral in the shallows; deep sea darker; the abyss a dark swirl
  for (const [x, y] of [[40, 144], [46, 152], [38, 152], [50, 146], [44, 140]] as [number, number][]) put(g, [[x, y], [x + 1, y], [x, y - 1]], 'c');
  ell(g, 24, 98, 14, 9, 'p', (c) => c === 't' || c === 'T');
  ell(g, 24, 214, 18, 12, 'p', (c) => c === 't' || c === 'T'); ell(g, 24, 214, 10, 7, 'k', (c) => c === 'p'); ell(g, 25, 213, 4, 3, 'p');
  // ---- Caves: mountains, the volcano, crystals, the rift
  for (const [x, b, h] of [[126, 98, 14], [144, 86, 18], [170, 82, 20], [196, 90, 16], [208, 102, 10], [112, 104, 9]] as [number, number, number][]) mountain(g, x, b, h);
  mountain(g, 232, 94, 18, '', 'n', 'K'); put(g, [[230, 76], [231, 76], [232, 76], [233, 76], [234, 76], [231, 77], [232, 77], [233, 77]], 'R'); put(g, [[232, 75], [231, 74], [233, 73], [232, 72]], 'y');
  for (const [x, y] of [[114, 84], [120, 86], [117, 82]] as [number, number][]) put(g, [[x, y], [x, y - 1], [x, y - 2], [x + 1, y]], 'q');
  put(g, [[166, 58], [167, 59], [168, 60], [169, 61], [170, 60], [171, 59]], 'k'); put(g, [[167, 60], [168, 61], [169, 62]], 'p');
  // ---- Wilds: forest, the tundra's snow, jungle, red badlands
  ell(g, 266, 100, 16, 11, 'e', (c) => c === 'G' || c === 'l' || c === 'N' || c === 'n'); ell(g, 267, 103, 11, 6, 'Q', (c) => c === 'e');
  // the forest: trees wherever the Wilds are plain grass (kept clear of the pins and the region name)
  for (let y = TOP + 4; y < H - 6; y += 7) for (let x = 4 + ((y * 5) % 7); x < W - 4; x += 8) {
    const jx = x + ((x * 13 + y * 7) % 5) - 2;
    if (g[y]?.[jx] !== 'G' || g[y + 4]?.[jx] !== 'G' || g[y - 3]?.[jx] !== 'G') continue;
    if (Object.values(AREA_AT).flat().some(([ax, ay]) => Math.abs(ax - jx) < 8 && Math.abs(ay - y) < 9)) continue;
    if (Math.abs(jx - 246) < 18 && Math.abs(y - 143) < 6) continue;
    tree(g, jx, y, ['g', 'g', 'l']);
  }
  for (const [x, y] of [[256, 94], [276, 96], [278, 106]] as [number, number][]) tree(g, x, y, ['n', 'e', 'e']);
  
  // jungle: a darker, denser patch in the south of the Wilds
  ell(g, 254, 168, 16, 11, 'g', (c) => c === 'G' || c === 'l');
  for (const [x, y] of [[242, 160], [262, 158], [268, 170], [244, 174], [258, 176]] as [number, number][]) tree(g, x, y, ['k', 'G', 'L']);
  ell(g, 286, 146, 12, 12, 'W', (c) => c === 'G' || c === 'l' || c === 'g'); for (const [x, y] of [[281, 140], [289, 152]] as [number, number][]) put(g, [[x, y], [x + 1, y], [x + 2, y], [x, y + 1], [x + 1, y + 1], [x + 2, y + 1]], 'R');
  // ---- Ruins: broken columns, the glacier, the sunken city under water
  for (const [x, y, h] of [[194, 182, 6], [200, 184, 4], [232, 196, 7], [240, 198, 5], [228, 200, 3]] as [number, number, number][]) {
    for (let j = 0; j < h; j++) put(g, [[x, y - j], [x + 1, y - j]], j === h - 1 ? 'S' : 'N');
    put(g, [[x - 1, y + 1], [x, y + 1], [x + 1, y + 1], [x + 2, y + 1]], 'n');
  }
  ell(g, 104, 194, 13, 8, 'A', (c) => c === 's' || c === 'W' || c === 'l' || c === 'L'); ell(g, 103, 192, 7, 4, 'e', (c) => c === 'A');
  for (const [x, y] of [[188, 228], [194, 230], [200, 227], [206, 231]] as [number, number][]) put(g, [[x, y], [x, y - 1], [x, y - 2], [x + 1, y - 2]], 'a');
  // ---- Town in the middle: a green with three houses and a flag
  ell(g, CX, CY + 2, 20, 12, 'L', (c) => c !== 'k' && c !== 'a');
  ell(g, CX, CY + 2, 18, 10, 'l', (c) => c === 'L' && false);
  house(g, CX - 16, CY - 6); house(g, CX - 4, CY - 9, 'P'); house(g, CX + 8, CY - 6, 'T');
  put(g, [[CX + 1, CY - 15], [CX + 1, CY - 14], [CX + 1, CY - 13], [CX + 1, CY - 12], [CX + 1, CY - 11], [CX + 1, CY - 10]], 'k');
  put(g, [[CX + 2, CY - 15], [CX + 3, CY - 15], [CX + 4, CY - 14], [CX + 2, CY - 14], [CX + 3, CY - 14], [CX + 2, CY - 13]], 'Y');
  // the town green belongs to no region (never fogged)
  for (let y = TOP; y < H; y++) for (let x = 0; x < W; x++) if (((x + 0.5 - CX) / 21) ** 2 + ((y + 0.5 - CY - 2) / 13) ** 2 <= 1) region[y]![x] = '';
  return { g, region };
}

const PIN_SPRITE = (fill: string): Sprite => ({ name: 'pin', w: 9, h: 9, rows: ['..kkkkk..', '.kFFFFFk.', 'kFFFFFFFk', 'kFFFFFFFk', 'kFFFFFFFk', 'kFFFFFFFk', 'kFFFFFFFk', '.kFFFFFk.', '..kkkkk..'].map((r) => r.replace(/F/g, fill)) });
const CLOUD: Sprite = { name: 'cloud', w: 21, h: 12, rows: [
  '.......kkkkk.........', '.....kkeeeeekk.......', '....keeeeeeeeek.kkk..', '.kkkeeeeeeeeeeekeeek.', 'keeeeeeeeeeeeeeeeeeek', 'keeeeeeeeeeeeeeeeeeek',
  'keeeeeeeeeeeeeeeeeeek', 'kQeeeeeeeeeeeeeeeeeQk', '.kQQeeeeeeeeeeeeeQQk.', '..kQQQQQQQQQQQQQQQk..', '...kkkkkkkkkkkkkkkk..', '.....................'] };
const MARKER: Sprite = { name: 'here', w: 9, h: 12, rows: ['..kkkkk..', '.kRRRRRk.', 'kRRceeRRk', 'kRReeeRRk', 'kRRRRRRRk', '.kRRRRRk.', '.kRRRRRk.', '..kRRRk..', '..kRRRk..', '...kRk...', '....k....', '.........'] };

/** Areas out at sea: fogged on their own patch of ocean (the land areas share their region's fog). */
const OCEAN: Record<RegionId, number[]> = { fish: [3, 4, 5], mine: [], hunt: [], dig: [5] };
const hash = (x: number, y: number) => (((x * 73856093) ^ (y * 19349663)) >>> 0);
/** One fog pixel: a lavender-and-white checker veil, thinning to a sparse dither at the edge (no alpha, docs/ART.md 2). */
function fogAt(g: Grid, x: number, y: number, u: number): void {
  // a veil, not a wall: the land shows through a checker, thinning towards the edge
  if (u < 0.72) { if ((x + y) % 2 === 0 || hash(x, y) % 5 === 0) g[y]![x] = (x + y) % 4 === 0 ? 'e' : 'Q'; }
  else if (u < 0.86) { if ((x + y) % 2 === 0 && (x % 2 === 0)) g[y]![x] = 'Q'; }
  else if (u < 1) { if ((x + 2 * y) % 4 === 0 && x % 2 === 0) g[y]![x] = 'Q'; }
}
/**
 * Fog: one soft layer per region that still has locked areas. It covers the region's land and lifts in a
 * circle round each open area ("the fog lifts as your skills grow"); locked ocean areas fog their patch of sea.
 */
function fog(g: Grid, region: string[][], d: MapData): void {
  for (const r of Object.keys(AREA_AT) as RegionId[]) {
    const lockedLand = d.regions[r].some((a) => a.locked !== null && !OCEAN[r].includes(a.tier));
    const open = d.regions[r].filter((a) => a.locked === null).map((a) => AREA_AT[r][a.tier - 1]!);
    if (lockedLand) {
      for (let y = TOP; y < H; y++) for (let x = 0; x < W; x++) {
        if (region[y]![x] !== r) continue;
        // clear round open areas, soft towards the edge of the clearing
        let near = 9;
        for (const [ox, oy] of open) near = Math.min(near, Math.hypot(x + 0.5 - ox, (y + 0.5 - oy) * 1.2) / 26);
        // and thinner where the region meets another one (a soft border, not a hard line)
        let border = 0;
        for (const [dx, dy] of [[3, 0], [-3, 0], [0, 3], [0, -3], [6, 0], [-6, 0], [0, 6], [0, -6]] as const) {
          const rr = region[y + dy]?.[x + dx];
          if (rr !== undefined && rr !== '' && rr !== r) border = Math.max(border, Math.abs(dx) + Math.abs(dy) === 3 ? 0.3 : 0.16);
          if (rr === '') border = Math.max(border, Math.abs(dx) + Math.abs(dy) === 3 ? 0.3 : 0.16);
        }
        const u = Math.max(0, 1.35 - near) + border + 0.05 * Math.sin(x * 0.7 + y * 0.4);
        if (near < 1.35) fogAt(g, x, y, 0.72 + u);   // edge of a clearing
        else fogAt(g, x, y, border ? 0.72 + border : u);
      }
    }
    for (const tier of OCEAN[r]) {
      const a = d.regions[r][tier - 1];
      if (!a || a.locked === null) continue;
      const [fx, fy] = AREA_AT[r][tier - 1]!;
      for (let y = TOP; y < H; y++) for (let x = 0; x < W; x++) {
        if (region[y]![x]) continue;
        const t = Math.hypot((x + 0.5 - fx) / 17, (y + 0.5 - fy) / 12) + 0.06 * Math.sin(x * 0.7 + y * 0.4);
        if (t < 1) fogAt(g, x, y, t);
      }
    }
  }
}

/** The island never changes, only the fog and pins: paint it once and copy it per card. */
let painted: { g: Grid; region: string[][] } | null = null;

export function pixelIslandMap(d: MapData): Buffer {
  painted ??= paint();
  const g = painted.g.map((r) => r.slice());
  const { region } = painted;
  fog(g, region, d);
  const c = createCanvas(W, H);
  const x = c.getContext('2d');
  for (let y = 0; y < H; y++) for (let i = 0; i < W; i++) {
    const ch = g[y]![i]!;
    x.fillStyle = ch === '.' ? PALETTE.p! : PALETTE[ch]!;
    x.fillRect(i, y, 1, 1);
  }
  // header: title, town, adventurer level
  const header = sprite('ui/header')!;
  nine(x, header, 0, 0, W, TOP);
  x.fillStyle = PALETTE.k!; x.fillRect(0, TOP - 1, W, 1);
  pixelText(x, "Oct's Island", 8, 5, '13px Pixelify', 'e', 'left', 'k');
  const tw = textWidth("Oct's Island", '13px Pixelify');
  pixelText(x, `· ${d.town}`, 14 + tw, 9, '8px Silk', 'Q', 'left');
  const pill = `ADVENTURER ${d.adventurerLevel}`;
  const pw = textWidth(pill, '8px Silk') + 14;
  nine(x, header, W - 8 - pw, 8, pw, 18);
  pixelText(x, pill, W - 8 - pw / 2, 12, '8px Silk', 'Y', 'center');
  // region names
  for (const [r, [name, lx, ly]] of Object.entries(LABEL) as [RegionId, [string, number, number]][]) {
    void r; pixelText(x, name, lx, ly, '8px Silk', 'e', 'center', 'k');
  }
  // pins on the open areas (region colour, dark number); under the fog only the next unlock gets a badge
  for (const r of Object.keys(AREA_AT) as RegionId[]) {
    for (const a of d.regions[r]) {
      if (a.locked !== null) continue;
      const [px, py] = AREA_AT[r][a.tier - 1]!;
      drawSprite(x, PIN_SPRITE(PIN[r]), px - 4, py - 4);
      pixelText(x, String(a.tier), px - 2, py - 4, '8px Silk', 'k', 'left');
    }
    const next = d.regions[r].find((a) => a.locked !== null);
    if (next) {
      const [px, py] = AREA_AT[r][next.tier - 1]!;
      drawSprite(x, CLOUD, px - 10, py - 6);
      if (next.locked) pixelText(x, next.locked, px, py - 4, '8px Silk', 'p', 'center');
      else drawSprite(x, sprite('ui/lock')!, px - 4, py - 4);
    }
  }
  if (d.here) {
    const [hx, hy] = AREA_AT[d.here.region][d.here.tier - 1]!;
    drawSprite(x, MARKER, hx - 4, hy - 16);
  }
  return upscale(c, 2).toBuffer('image/png');
}
