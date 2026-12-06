/**
 * The pixel art swap (docs/ART.md 6): renders every item, tool and pet from its sprite (assets/sprites/items)
 * to the same files the bot already uses, so nothing else changes:
 *   assets/items/<id>.png              32×32, the sprite at 1× (the website scales it 2×/3× with image-rendering: pixelated)
 *   assets/items/<id>.emoji.png        128×128 (the 32 px sprite at 4×): uploaded as application emoji
 *   assets/items/<id>.card.png         256×256 (8×): the picture on catches, crates and /iteminfo
 *   assets/items/<id>.silhouette.png   256×256, book items: "not found yet"
 *   assets/items/<crop>.wilted.png     256×256, crops: wilted in the garden
 *   assets/items/manifest.json         id → hash of the emoji image (src/lib/itemArt.ts uploads changes)
 * Shiny items (<id>_s) use their item's sprite with the shiny recolour and a sparkle.
 * Townsfolk portraits are `npc_<id>` (64×64 sprites in assets/sprites/chars): emoji 128 px, card 256 px.
 *   npx tsx scripts/sprites/build-art.ts
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { items } from '../../src/content/items';
import { crops } from '../../src/content/garden';
import { npcs } from '../../src/content/townsfolk';
import { baseOfShiny, isBookItem } from '../../src/content/collection';
import { pickaxes, rods, shovels, weapons } from '../../src/content/tools';
import { remap, shiny, silhouette, sprite, spriteCanvas, WILTED, type Sprite } from '../../src/lib/pixel';

const outDir = join(__dirname, '..', '..', 'assets', 'items');
mkdirSync(outDir, { recursive: true });
for (const f of readdirSync(outDir)) if (f.endsWith('.png')) rmSync(join(outDir, f));

const need = (id: string): Sprite => {
  const s = sprite(`items/${id}`);
  if (!s) throw new Error(`No sprite for ${id}: add assets/sprites/items/${id}.txt`);
  return s;
};
const ids = [
  ...items.map((i) => i.id),
  'pet_dog', 'pet_cat', 'pet_parrot', 'pet_octopus',
  ...[...pickaxes, ...rods, ...weapons, ...shovels].map((t) => t.id),
];
const png = (s: Sprite, scale: number) => spriteCanvas(s, scale).toBuffer('image/png');
const manifest: Record<string, string> = {};
for (const id of ids) {
  const base = baseOfShiny(id);
  const s = base ? shiny(need(base)) : need(id);
  const emoji = png(s, 4);
  writeFileSync(join(outDir, `${id}.png`), png(s, 1));
  writeFileSync(join(outDir, `${id}.emoji.png`), emoji);
  writeFileSync(join(outDir, `${id}.card.png`), png(s, 8));
  if (isBookItem(id)) writeFileSync(join(outDir, `${id}.silhouette.png`), png(silhouette(s), 8));
  manifest[id] = createHash('sha256').update(emoji).digest('hex').slice(0, 6);
}
// Townsfolk portraits (64×64, scripts/sprites/folk.py): emoji at 2× (128 px), the quest thumbnail at 4×, 1× for the website
for (const n of npcs) {
  const s = sprite(`chars/${n.id}`);
  if (!s) throw new Error(`No portrait for ${n.id}: add assets/sprites/chars/${n.id}.txt`);
  const id = `npc_${n.id}`;
  const emoji = png(s, 2);
  writeFileSync(join(outDir, `${id}.png`), png(s, 1));
  writeFileSync(join(outDir, `${id}.emoji.png`), emoji);
  writeFileSync(join(outDir, `${id}.card.png`), png(s, 4));
  manifest[id] = createHash('sha256').update(emoji).digest('hex').slice(0, 6);
}
for (const c of crops) writeFileSync(join(outDir, `${c.id}.wilted.png`), png(remap(need(c.id), WILTED), 8));
writeFileSync(join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`✅ ${ids.length} items, tools and pets rendered from pixel sprites (emoji 128 px, card 256 px)`);
