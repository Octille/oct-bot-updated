/**
 * The full item-art contact sheet (art phase A): every item and tool on its rarity frame at card size, with
 * the 32 px and 22 px emoji beside it, its icon name and rarity; loose matches flagged in amber.
 *   npx tsx scripts/icons/items-sheet.ts <out.png>
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import { items } from '../../src/content/items';
import { pickaxes, rods, shovels, weapons } from '../../src/content/tools';
import { itemFrameSvg } from './itemArt';
import { ITEM_ART, PET_ART, TOOL_ART } from './itemMap';
import { pets, type PetSpecies } from '../../src/content/pets';
import { baseOfShiny } from '../../src/content/collection';

interface Row { id: string; name: string; rarity: string; icon: string; loose?: string; pips?: number; shiny?: boolean }
const itemRows = (filter: (id: string, type: string) => boolean): Row[] =>
  // Shinies (content/collection.ts) aren't rows of their own: `--shiny` shows the style on chosen items
  items.filter((i) => !baseOfShiny(i.id) && filter(i.id, i.type)).map((i) => {
    const a = ITEM_ART[i.id];
    if (!a) throw new Error(`No art for item ${i.id}`);
    return { id: i.id, name: i.name, rarity: i.rarity, icon: a.icon, loose: a.loose };
  });
const toolRows = (list: readonly { id: string; name: string }[]): Row[] =>
  list.map((t) => {
    const a = TOOL_ART[t.id];
    if (!a) throw new Error(`No art for tool ${t.id}`);
    return { id: t.id, name: t.name, rarity: a.rarity!, icon: a.icon, loose: a.loose, pips: a.pips };
  });

const allGroups: [string, Row[]][] = [
  ['Fish', itemRows((id) => id.startsWith('fish_'))],
  ['Hunting', itemRows((id) => id.startsWith('hunt_'))],
  ['Digging', itemRows((id) => id.startsWith('dig_'))],
  ['Fossils', itemRows((id) => id.startsWith('fos_'))],
  ['Crime', itemRows((id) => id.startsWith('crime_'))],
  ['Gems', itemRows((id) => id.startsWith('gem_'))],
  ['Collectibles', itemRows((id, type) => type === 'collectible' && !/^(dig|crime|fos|bug)_/.test(id))],
  ['Crafting materials (common · fine · flawless)', itemRows((_, type) => type === 'resource')],
  ['Crops', itemRows((_, type) => type === 'crop')],
  ['Seeds (one icon per grow time)', itemRows((_, type) => type === 'seed')],
  ['Bugs', itemRows((id) => id.startsWith('bug_'))],
  ['Consumables', itemRows((_, type) => type === 'consumable')],
  ['Crates', itemRows((_, type) => type === 'crate')],
  ['Pets (no rarity: ₪40k pets rare, the ₪60k octopus epic)', Object.entries(PET_ART).map(([id, a]) => ({ id, name: pets[id.replace('pet_', '') as PetSpecies].name, rarity: a.rarity!, icon: a.icon, loose: a.loose }))],
  ['Tools (framed by tier; the game gives tools no rarity)', [...toolRows(rods), ...toolRows(weapons), ...toolRows(pickaxes), ...toolRows(shovels)]],
];
// --only id,id: just those entries (to preview changes)
const onlyArg = process.argv.indexOf('--only');
const only = onlyArg > 0 ? new Set(process.argv[onlyArg + 1]!.split(',')) : null;
const groups = allGroups.map(([t, r]): [string, Row[]] => [t, only ? r.filter((x) => only.has(x.id)) : r]).filter(([, r]) => r.length);
// --shiny id,id: a row of those items in the shiny style
const shinyArg = process.argv.indexOf('--shiny');
if (shinyArg > 0) {
  const ids = new Set(process.argv[shinyArg + 1]!.split(','));
  groups.push(['Shiny style (any find can be shiny)', allGroups.flatMap(([, r]) => r).filter((x) => ids.has(x.id)).map((x) => ({ ...x, shiny: true, loose: undefined }))]);
}
const total = groups.reduce((n, [, r]) => n + r.length, 0);
const covered = new Set(allGroups.flatMap(([, r]) => r.map((x) => x.id)));
const missing = items.filter((i) => !baseOfShiny(i.id) && !covered.has(i.id)).map((i) => i.id);
if (missing.length) throw new Error(`Items not on the sheet: ${missing.join(', ')}`);

const COLS = 6;
const CW = 210;
const CH = 196;
const W = COLS * CW + 20;
const parts: string[] = [];
let y = 100;
const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
for (const [title, rows] of groups) {
  parts.push(`<text x="20" y="${y}" font-family="Poppins" font-weight="700" font-size="20" fill="#ffffff">${esc(title)} · ${rows.length}</text>`);
  y += 16;
  rows.forEach((r, i) => {
    const x = 14 + (i % COLS) * CW;
    const cy = y + Math.floor(i / COLS) * CH;
    if (r.loose) parts.push(`<rect x="${x - 4}" y="${cy - 4}" width="${CW - 8}" height="${CH - 10}" rx="12" fill="none" stroke="#f0b232" stroke-width="2" stroke-dasharray="6 4"/>`);
    parts.push(
      `<svg x="${x + 6}" y="${cy + 4}" width="104" height="104">${itemFrameSvg(r.icon, r.rarity, 104, { pips: r.pips, shiny: r.shiny })}</svg>`,
      `<svg x="${x + 128}" y="${cy + 12}" width="32" height="32">${itemFrameSvg(r.icon, r.rarity, 32, { pips: r.pips, shiny: r.shiny })}</svg>`,
      `<svg x="${x + 133}" y="${cy + 60}" width="22" height="22">${itemFrameSvg(r.icon, r.rarity, 22, { pips: r.pips, shiny: r.shiny })}</svg>`,
      `<text x="${x + 6}" y="${cy + 128}" font-family="Poppins" font-weight="600" font-size="14" fill="#f2f3f5">${esc(r.name)}</text>`,
      `<text x="${x + 6}" y="${cy + 146}" font-family="Poppins" font-size="12" fill="#b5bac1">${r.shiny ? 'shiny · ' : ''}${r.rarity} · ${esc(r.icon)}${r.pips ? ` · tier ${r.pips}` : ''}</text>`,
    );
    if (r.loose) parts.push(`<text x="${x + 6}" y="${cy + 163}" font-family="Poppins" font-weight="600" font-size="12" fill="#f0b232">LOOSE MATCH</text>`);
  });
  y += Math.ceil(rows.length / COLS) * CH + 30;
}
const H = y + 10;
const loose = groups.flatMap(([, r]) => r.filter((x) => x.loose));
const sheet = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="100%" height="100%" fill="#313338"/>
  <text x="20" y="36" font-family="Poppins" font-weight="700" font-size="24" fill="#ffffff">${only ? `OctBot item art: ${total} new or changed` : `OctBot item art: all ${total}: item, icon, rarity`}</text>
  <text x="20" y="62" font-family="Poppins" font-size="14" fill="#b5bac1">Card size, with the 32 px and 22 px emoji beside each. Icons: game-icons.net (CC BY 3.0). Dashed amber box = loose match (${loose.length}).</text>
  ${parts.join('\n  ')}
</svg>`;
const fonts = ['Poppins-Regular.ttf', 'Poppins-SemiBold.ttf', 'Poppins-Bold.ttf'].map((f) => join(__dirname, '..', '..', 'assets', 'fonts', f));
const png = new Resvg(sheet, { font: { fontFiles: fonts, loadSystemFonts: false, defaultFontFamily: 'Poppins' } }).render().asPng();
writeFileSync(process.argv[2] ?? 'items-sheet.png', png);
console.log(`${total} entries, ${loose.length} loose, ${W}×${H}, ${(png.length / 1024).toFixed(0)} KB`);
for (const l of loose) console.log(`loose: ${l.name} → ${l.icon}: ${l.loose}`);
