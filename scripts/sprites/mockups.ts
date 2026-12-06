// Before/after mockups of real screens (old art vs the pixel set), drawn like Discord embeds on its dark or
// light theme. Usage: npx tsx scripts/sprites/mockups.ts <dark|light> <out.png> <new garden card png>
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createCanvas, GlobalFonts, loadImage, type Image, type SKRSContext2D, type Canvas } from '@napi-rs/canvas';
import { drawSprite, loadSprite, PALETTE, upscale, type Sprite } from './lib';
import { bookPageCard, gardenCard, loadGardenArt } from '../../src/lib/cards';
import { crops } from '../../src/content/garden';

const [theme, out, newGardenPath] = process.argv.slice(2) as ['dark' | 'light', string, string];
const ROOT = join(__dirname, '..', '..');
GlobalFonts.registerFromPath('/System/Library/Fonts/SFNS.ttf', 'UI');
GlobalFonts.registerFromPath(join(ROOT, 'assets', 'fonts', 'PixelifySans.ttf'), 'Pixelify');
GlobalFonts.registerFromPath(join(ROOT, 'assets', 'fonts', 'Silkscreen-Regular.ttf'), 'Silk');
const T = theme === 'dark'
  ? { bg: '#313338', embed: '#2b2d31', text: '#dbdee1', muted: '#949ba4', head: '#f2f3f5', grey: '#4e5058', icon: '#80848e', brand: '#7f83be' }
  : { bg: '#ffffff', embed: '#f2f3f5', text: '#313338', muted: '#5c5e66', head: '#060607', grey: '#6d6f78', icon: '#80848e', brand: '#7f83be' };
const GREEN = '#248046';
const BRAND = '#6066ae';

// ---- art, old and new
const spriteCanvas = (s: Sprite, scale: number, recolor?: string): Canvas => {
  const c = createCanvas(s.w * scale, s.h * scale);
  const x = c.getContext('2d');
  s.rows.forEach((r, j) => [...r].forEach((ch, i) => { if (ch === '.') return; x.fillStyle = recolor && ch === 'P' ? recolor : PALETTE[ch]!; x.fillRect(i * scale, j * scale, scale, scale); }));
  return c;
};
const newItem = (id: string) => spriteCanvas(loadSprite(join(ROOT, 'assets', 'sprites', 'items', `${id}.txt`)), 4);
const newIcon = (key: string, col: string) => spriteCanvas(loadSprite(join(ROOT, 'assets', 'sprites', 'icons', `${key}.txt`)), 4, col);
const imgCache = new Map<string, Image>();
async function img(path: string): Promise<Image> {
  if (!imgCache.has(path)) imgCache.set(path, await loadImage(readFileSync(path)));
  return imgCache.get(path)!;
}
async function oldItem(id: string) { return img(join(ROOT, 'assets', 'items', `${id}.emoji.png`)); }
async function oldIcon(key: string, v: 'grey' | 'brand') {
  const p = join(ROOT, 'assets', 'icons', `${key}.${v}.png`);
  return img(existsSync(p) ? p : join(ROOT, 'assets', 'icons', `${key}.fixed.png`));
}

// ---- a tiny embed layout
type Part = string | { b: string } | { item: string } | { icon: string } | { muted: string } | { bar: string };
interface Screen {
  title: { icon: string; text: string };
  lines: Part[][];
  thumb?: string;                 // item id
  image?: { old: Image | Canvas; new: Image | Canvas };
  buttons: ([string, 'grey' | 'green'] | [string, 'grey' | 'green', string])[];
}
const W = 560;
async function drawEmbed(x: SKRSContext2D, ox: number, oy: number, s: Screen, art: 'old' | 'new'): Promise<number> {
  const pad = 14;
  const lineH = 22;
  const imgH = s.image ? Math.round(400 * (s.image[art].height / s.image[art].width)) : 0;
  const h = pad + 26 + s.lines.length * lineH + (s.image ? imgH + 12 : 0) + pad;
  x.fillStyle = T.embed; x.beginPath(); x.roundRect(ox, oy, W, h, 6); x.fill();
  x.fillStyle = BRAND; x.beginPath(); x.roundRect(ox, oy, 4, h, [6, 0, 0, 6]); x.fill();
  let y = oy + pad;
  // title with its icon
  const ti = await oldIcon(s.title.icon, 'brand');   // interface icons stay line icons (docs/ART.md 0)
  x.imageSmoothingEnabled = true; x.drawImage(ti, ox + 16, y, 22, 22);
  x.fillStyle = T.head; x.font = 'bold 16px UI'; x.textBaseline = 'middle'; x.fillText(s.title.text, ox + 44, y + 11);
  y += 30;
  for (const line of s.lines) {
    let cx = ox + 16;
    for (const p of line) {
      if (typeof p === 'string' || 'b' in p || 'muted' in p) {
        const t = typeof p === 'string' ? p : 'b' in p ? p.b : p.muted;
        x.font = `${typeof p !== 'string' && 'b' in p ? 'bold ' : ''}15px UI`;
        x.fillStyle = typeof p !== 'string' && 'muted' in p ? T.muted : T.text;
        x.fillText(t, cx, y + 10); cx += x.measureText(t).width;
      } else {
        if ('bar' in p) { x.imageSmoothingEnabled = true; x.drawImage(await oldIcon(p.bar, 'grey'), cx, y, 22, 22); cx += 22; continue; }
        const e = 'item' in p ? (art === 'old' ? await oldItem(p.item) : newItem(p.item)) : await oldIcon(p.icon, 'grey');
        x.imageSmoothingEnabled = true; x.drawImage(e, cx + 1, y, 22, 22); cx += 25;
      }
    }
    y += lineH;
  }
  if (s.thumb) {
    const t = art === 'old' ? await img(join(ROOT, 'assets', 'items', `${s.thumb}.card.png`)) : upscale(newItem(s.thumb), 1);
    x.imageSmoothingEnabled = art === 'old'; x.drawImage(t, ox + W - 96, oy + 14, 80, 80); x.imageSmoothingEnabled = true;
  }
  if (s.image) {
    x.imageSmoothingEnabled = art === 'old';
    x.drawImage(s.image[art], ox + 16, y + 6, 400, imgH);
    x.imageSmoothingEnabled = true;
  }
  // buttons under the embed
  let bx = ox; const by = oy + h + 8;
  for (const [label, style, icon] of s.buttons) {
    x.font = '500 14px UI'; const lw = label ? x.measureText(label).width : 0; const w = lw + 32 + (icon ? 24 : 0) - (icon && !label ? 8 : 0);
    x.fillStyle = style === 'green' ? GREEN : T.grey; x.beginPath(); x.roundRect(bx, by, w, 32, 6); x.fill();
    if (icon) { x.imageSmoothingEnabled = true; x.drawImage(await img(join(ROOT, 'assets', 'icons', `${icon}.white.png`)), bx + 12, by + 7, 18, 18); }
    x.fillStyle = '#ffffff'; x.fillText(label, bx + 16 + (icon ? 22 : 0), by + 16); bx += w + 8;
  }
  return h + 48;
}

// ---- the pixel collection book page (new): sprites on a parchment panel, missing ones as silhouettes
function pixelBook(items: string[], found: Set<string>, total: number): Canvas {
  const cell = 40, cols = 6, rows = Math.ceil(items.length / cols);
  const Wc = cols * cell + 16, Hc = rows * cell + 40;
  const c = createCanvas(Wc, Hc); const x = c.getContext('2d');
  x.fillStyle = PALETTE.S!; x.fillRect(0, 0, Wc, Hc);
  x.fillStyle = PALETTE.k!; x.fillRect(0, 0, Wc, 1); x.fillRect(0, Hc - 1, Wc, 1); x.fillRect(0, 0, 1, Hc); x.fillRect(Wc - 1, 0, 1, Hc);
  x.fillStyle = PALETTE.p!; x.fillRect(1, 1, Wc - 2, 22);
  x.fillStyle = PALETTE.s!; x.fillRect(1, 23, Wc - 2, 1);
  const label = createCanvas(300, 30); const l = label.getContext('2d'); l.font = '13px Pixelify'; l.fillStyle = '#fff'; l.textBaseline = 'top'; l.fillText('Fish', 0, 4);
  l.font = '8px Silk'; l.fillText(`${found.size}/${total}`, 200, 8);
  const d = l.getImageData(0, 0, 300, 30).data;
  for (let j = 0; j < 30; j++) for (let i = 0; i < 300; i++) if (d[(j * 300 + i) * 4 + 3]! >= 120) { x.fillStyle = PALETTE.e!; x.fillRect(8 + i, j, 1, 1); }
  items.forEach((id, k) => {
    const s = loadSprite(join(ROOT, 'assets', 'sprites', 'items', `${id}.txt`));
    const gx = 8 + (k % cols) * cell + 4, gy = 30 + Math.floor(k / cols) * cell + 4;
    x.fillStyle = PALETTE.s!; x.fillRect(gx - 2, gy - 2, 36, 36);
    if (found.has(id)) drawSprite(x, s, gx, gy);
    else drawSprite(x, { ...s, rows: s.rows.map((r) => r.replace(/[^.]/g, (ch) => (ch === 'k' ? 'k' : 'W'))) }, gx, gy);
  });
  return upscale(c, 2);
}

(async () => {
  // Real cards: the live garden card and book page, against the pixel versions
  await loadGardenArt(crops.map((c) => c.id));
  const oldGarden = await loadImage(gardenCard({
    title: 'Your garden', status: 'next in 12m',
    land: [
      { state: 'ready', crop: 'crop_carrot', name: 'Carrot', sub: 'Ready' },
      { state: 'leafy', crop: 'crop_carrot', name: 'Carrot', sub: '7m', progress: 0.78, watered: true },
      { state: 'seed', crop: 'crop_garlic', name: 'Garlic', sub: '54m', progress: 0.1 },
      { state: 'locked', name: 'Next bed', sub: '₪25,000' },
    ],
    tide: null, tideLocked: 'Unlocks at Fishing 10', moreLater: 2,
  }));
  const newGarden = await loadImage(readFileSync(newGardenPath));
  const fish = ['fish_sardine', 'fish_perch', 'fish_carp', 'fish_mackerel', 'fish_bass', 'fish_trout', 'fish_catfish', 'fish_salmon', 'fish_puffer', 'fish_tuna', 'fish_swordfish', 'fish_octopus', 'fish_shark', 'fish_koi', 'fish_coelacanth', 'fish_kraken', 'fish_minnow', 'fish_eel'];
  const found = new Set(fish.filter((_, i) => i % 3 !== 2));
  const oldBook = await loadImage(await bookPageCard({ title: 'Fish', items: fish, found, shiny: new Set(), foundCount: found.size, total: 36, shinyCount: 0, accent: '#7f83be' }));
  const newBook = pixelBook(fish, found, 36);

  const screens: [string, Screen][] = [
    ['Inventory', { title: { icon: 'inventory', text: 'Inventory' }, buttons: [['Back', 'grey'], ['Sell', 'green'], ['Open crate', 'green']], lines: [
      [{ item: 'fish_koi' }, ' ', { b: 'Golden Koi' }, ' ×1 ', { muted: '· Legendary' }],
      [{ item: 'fish_salmon' }, ' ', { b: 'Salmon' }, ' ×3 ', { muted: '· Rare' }],
      [{ item: 'gem_ruby' }, ' ', { b: 'Ruby' }, ' ×2 ', { muted: '· Epic' }],
      [{ item: 'crop_carrot' }, ' ', { b: 'Carrot' }, ' ×12 ', { muted: '· Common' }],
      [{ item: 'mat_ore_f' }, ' ', { b: 'Fine Ore' }, ' ×8 ', { muted: '· Uncommon' }],
      [{ item: 'crate_common' }, ' ', { b: 'Common Crate' }, ' ×1'],
      [{ item: 'bug_ladybug' }, ' ', { b: 'Ladybug' }, ' ×1 ', { muted: '· Uncommon' }],
    ] }],
    ['A fishing catch', { title: { icon: 'fish', text: 'Fish › Caught!' }, thumb: 'fish_koi', buttons: [['Menu', 'grey'], ['Fish again', 'green']], lines: [
      [{ icon: 'success' }, ' Caught a ', { item: 'fish_koi' }, ' ', { b: 'Golden Koi' }, ' · 6.2 kg · ', { icon: 'legendary' }, ' Legendary'],
      ['Reeled in 0.41s after the bite.'],
      ['Fresh-catch bonus ', { b: '+₪ 1,240' }],
      [{ muted: 'Fishing 14 · 1,210/1,300 XP · +75 XP · Pond' }],
    ] }],
    ['The shop', { title: { icon: 'shop', text: 'Shop › Tools' }, buttons: [['Back', 'grey'], ['Buy', 'green']], lines: [
      [{ icon: 'currency' }, ' Wallet ', { b: '₪ 48,200' }],
      [{ item: 'pick_iron' }, ' ', { b: 'Iron Pickaxe' }, ' · ₪ 12,000 ', { muted: '· +40% mining' }],
      [{ item: 'rod_carbon' }, ' ', { b: 'Carbon Rod' }, ' · ₪ 18,500 ', { muted: '· bigger bite window' }],
      [{ item: 'weapon_bow' }, ' ', { b: 'Hunting Bow' }, ' · ₪ 9,000'],
      [{ item: 'shovel_steel' }, ' ', { b: 'Steel Shovel' }, ' · ₪ 15,000'],
      [{ item: 'luck_potion' }, ' ', { b: 'Luck Potion' }, ' · ₪ 6,000'],
    ] }],
    ['Crafting', { title: { icon: 'work', text: 'Craft › Tools' }, buttons: [['Back', 'grey'], ['Craft', 'green']], lines: [
      [{ item: 'pick_gold' }, ' ', { b: 'Gold Pickaxe' }, ': ₪ 32,000 +'],
      ['     ', { item: 'mat_ore_f' }, ' 20 Fine Ore · ', { item: 'mat_crystal' }, ' 10 Crystal · ', { item: 'mat_wood' }, ' 5 Wood'],
      [{ item: 'rod_pro' }, ' ', { b: 'Pro Rod' }, ': ₪ 40,000 +'],
      ['     ', { item: 'mat_scales_x' }, ' 6 Flawless Scales · ', { item: 'mat_shells_f' }, ' 12 Fine Shells'],
      [{ item: 'xp_boost' }, ' ', { b: 'XP Boost' }, ': ₪ 5,600 + ', { item: 'mat_crystal_f' }, ' 4 Fine Crystal'],
    ] }],
    ['The garden card', { title: { icon: 'shop', text: 'Garden' }, image: { old: oldGarden, new: newGarden }, buttons: [['Menu', 'grey'], ['Harvest all', 'green'], ['Water all', 'grey']], lines: [
      [{ muted: 'Plant below. Water once: −20% time.' }],
    ] }],
    ['A collection book page', { title: { icon: 'fishdex', text: 'Your collection › Fish' }, image: { old: oldBook, new: newBook }, buttons: [['Fish', 'green'], ['Animals', 'grey'], ['Gems', 'grey'], ['Sets', 'grey']], lines: [
      ['Found ', { b: `${found.size}/36` }, ' · next: ', { b: '50%' }, ' pays ₪ 5,000'],
    ] }],
    ['The music player', { title: { icon: 'music', text: 'Now playing' }, buttons: [['', 'grey', 'mp_back'], ['', 'green', 'mp_pause'], ['', 'grey', 'mp_next'], ['', 'grey', 'mp_loop'], ['', 'grey', 'mp_queue']], lines: [
      [{ b: 'Ocean Eyes' }, { muted: ' · Billie Eilish' }],
      [{ muted: '1:24 ' }, { bar: 'bar_lf' }, { bar: 'bar_f' }, { bar: 'bar_f' }, { bar: 'bar_f' }, { bar: 'bar_k' }, { bar: 'bar_e' }, { bar: 'bar_e' }, { bar: 'bar_e' }, { bar: 'bar_e' }, { bar: 'bar_re' }, { muted: ' 3:20' }],
      [{ icon: 'tts' }, { muted: ' 4 up next · volume 80% · requested by Oct' }],
    ] }],
    ['/settings', { title: { icon: 'settings', text: 'Settings' }, buttons: [['Back', 'grey'], ['Edit', 'green', 'settings']], lines: [
      [{ icon: 'music' }, ' ', { b: 'Music' }, { muted: ' · DJ role: none · 24/7: off' }],
      [{ icon: 'tts' }, ' ', { b: 'TTS' }, { muted: ' · on in #general' }],
      [{ icon: 'moderation' }, ' ', { b: 'Mod log' }, { muted: ' · #mod-log' }],
      [{ icon: 'roles' }, ' ', { b: 'Level roles' }, { muted: ' · 3 set' }],
      [{ icon: 'success' }, ' Saved. ', { icon: 'warning' }, ' 1 channel missing a permission'],
    ] }],
  ];

  // Lay out: OLD | NEW, one screen per row
  const sizes: number[] = [];
  const scratch = createCanvas(10, 10).getContext('2d');
  for (const [, s] of screens) sizes.push(await drawEmbed(scratch, 0, 0, s, 'old'));
  const gap = 40, colW = W + gap, top = 70;
  const H = top + sizes.reduce((a, b) => a + b + 44, 0);
  const SCALE = 2;
  const c = createCanvas((colW * 2 + 40) * SCALE, H * SCALE);
  const x = c.getContext('2d');
  x.scale(SCALE, SCALE);
  x.fillStyle = T.bg; x.fillRect(0, 0, colW * 2 + 40, H);
  x.fillStyle = T.head; x.font = 'bold 22px UI'; x.textBaseline = 'middle';
  x.fillText(`Before (live)`, 20, 34); x.fillText(`After (line icons + pixel game art)`, 20 + colW, 34);
  x.font = '13px UI'; x.fillStyle = T.muted; x.fillText(`Discord ${theme} theme · emoji at 22 px · interface icons unchanged`, 20 + colW, 58);
  let y = top;
  for (const [name, s] of screens) {
    x.fillStyle = T.muted; x.font = 'bold 12px UI'; x.fillText(name.toUpperCase(), 20, y + 8);
    await drawEmbed(x, 20, y + 20, s, 'old');
    await drawEmbed(x, 20 + colW, y + 20, s, 'new');
    y += sizes[screens.findIndex(([n]) => n === name)]! + 44;
  }
  writeFileSync(out, c.toBuffer('image/png'));
  console.log('ok', theme);
})().catch((e) => { console.error(e); process.exit(1); });
