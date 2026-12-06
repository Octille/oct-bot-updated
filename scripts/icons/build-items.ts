/**
 * Renders the item art (scripts/icons/itemMap.ts) to assets/items/:
 *   <id>.emoji.png  128×128, from the emoji-size artwork (bolder, fewer details): uploaded as application emoji
 *   <id>.card.png   256×256, the card artwork: shown as the picture on catches, crates and /iteminfo
 *   <id>.silhouette.png  256×256, book items only: how a missing item looks in /collection
 * and assets/items/manifest.json (`<id>` → hash of the emoji image), which the bot uses to upload new or
 * changed emoji at startup (src/lib/itemArt.ts).
 *   npx tsx scripts/icons/build-items.ts
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import { items } from '../../src/content/items';
import { crops } from '../../src/content/garden';
import { baseOfShiny, isBookItem } from '../../src/content/collection';
import { pickaxes, rods, shovels, weapons } from '../../src/content/tools';
import { itemFrameSvg } from './itemArt';
import { ITEM_ART, PET_ART, TOOL_ART } from './itemMap';

const outDir = join(__dirname, '..', '..', 'assets', 'items');
mkdirSync(outDir, { recursive: true });
for (const f of readdirSync(outDir)) if (f.endsWith('.png')) rmSync(join(outDir, f));

const entries: { id: string; icon: string; rarity: string; pips?: number; shiny?: boolean }[] = [
  ...items.map((i) => {
    // Shiny book items (content/collection.ts) use their item's art with the shiny treatment
    const base = baseOfShiny(i.id);
    const a = ITEM_ART[base ?? i.id];
    if (!a) throw new Error(`No art for item ${i.id}: add it to scripts/icons/itemMap.ts`);
    return { id: i.id, icon: a.icon, rarity: i.rarity as string, pips: a.pips, shiny: !!base };
  }),
  // Pets (art phase B)
  ...Object.entries(PET_ART).map(([id, a]) => ({ id, icon: a.icon, rarity: a.rarity!, pips: undefined as number | undefined, shiny: false })),
  ...[...pickaxes, ...rods, ...weapons, ...shovels].map((t) => {
    const a = TOOL_ART[t.id];
    if (!a?.rarity) throw new Error(`No art for tool ${t.id}: add it to scripts/icons/itemMap.ts`);
    return { id: t.id, icon: a.icon, rarity: a.rarity, pips: a.pips };
  }),
];

const render = (svg: string, px: number) => Buffer.from(new Resvg(svg, { fitTo: { mode: 'width', value: px }, background: 'rgba(0,0,0,0)' }).render().asPng());
const manifest: Record<string, string> = {};
for (const e of entries) {
  // The emoji is the 32 px artwork scaled up, so Discord's 22–48 px emoji look like the emoji previews
  const emoji = render(itemFrameSvg(e.icon, e.rarity, 32, { pips: e.pips, shiny: e.shiny }), 128);
  const card = render(itemFrameSvg(e.icon, e.rarity, 256, { pips: e.pips, shiny: e.shiny }), 256);
  // Collection book: the "not found yet" picture
  if (isBookItem(e.id)) writeFileSync(join(outDir, `${e.id}.silhouette.png`), render(itemFrameSvg(e.icon, e.rarity, 256, { silhouette: true }), 256));
  writeFileSync(join(outDir, `${e.id}.emoji.png`), emoji);
  writeFileSync(join(outDir, `${e.id}.card.png`), card);
  manifest[e.id] = createHash('sha256').update(emoji).digest('hex').slice(0, 6);
}
// Garden card art (src/lib/cards.ts gardenCard): a "wilted" picture of every crop (brownish and
// desaturated), and the growth-stage and badge icons, white or tinted, from game-icons.net
const WILT = '0.40 0.45 0.10 0 0.02  0.32 0.40 0.08 0 0.01  0.22 0.28 0.07 0 0  0 0 0 1 0';
for (const c of crops) {
  const a = ITEM_ART[c.id]!;
  const inner = itemFrameSvg(a.icon, c.rarity, 256).replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256"><defs><filter id="w"><feColorMatrix type="matrix" values="${WILT}"/></filter></defs><g filter="url(#w)">${inner}</g></svg>`;
  writeFileSync(join(outDir, `${c.id}.wilted.png`), render(svg, 256));
}
const gardenDir = join(__dirname, '..', '..', 'assets', 'garden');
mkdirSync(gardenDir, { recursive: true });
const icons = JSON.parse(readFileSync(join(__dirname, '..', '..', 'node_modules', '@iconify-json', 'game-icons', 'icons.json'), 'utf8')) as { icons: Record<string, { body: string }> };
const flat = (name: string, color: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 512 512"><g fill="${color}" color="${color}">${icons.icons[name]!.body}</g></svg>`;
for (const [file, name, color] of [
  ['seed', 'plant-seed', '#e9d6aa'], ['sprout', 'sprout', '#8ee07a'], ['leafy', 'three-leaves', '#8ee07a'],
  ['tide-sprout', 'sprout', '#5ee0d0'], ['tide-leafy', 'algae', '#5ee0d0'], ['lock', 'padlock', '#ffffff'], ['drop', 'water-drop', '#ffffff'],
] as const) writeFileSync(join(gardenDir, `${file}.png`), render(flat(name, color), 128));

writeFileSync(join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`✅ Rendered ${entries.length} items to assets/items/ (emoji 128 px, card 256 px)`);
