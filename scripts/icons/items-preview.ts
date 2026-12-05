/**
 * A preview sheet of item icons on their rarity frames (art phase A, docs/ECONOMY-REWORK.md 13.6).
 *   npx tsx scripts/icons/items-preview.ts <out.png>
 * Icons: game-icons.net (CC BY 3.0) through @iconify-json/game-icons.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import { itemFrameSvg } from './itemArt';

const SAMPLES: [string, string, string][] = [
  ['Sardine', 'common', 'double-fish'],
  ['Common Crate', 'common', 'wooden-crate'],
  ['Quartz', 'uncommon', 'crystal-cluster'],
  ['Salmon', 'rare', 'salmon'],
  ['Fossil', 'rare', 'ammonite-fossil'],
  ['Octopus', 'epic', 'octopus'],
  ['Ruby', 'epic', 'fire-gem'],
  ['Golden Koi', 'legendary', 'circling-fish'],
  ['Pirate Chest', 'legendary', 'open-treasure-chest'],
  ['Oct, the Kraken', 'mythic', 'kraken-tentacle'],
];

const CELL_W = 240;
const CELL_H = 230;
const cols = 5;
const W = cols * CELL_W;
const H = Math.ceil(SAMPLES.length / cols) * CELL_H + 70;
const parts: string[] = [];
SAMPLES.forEach(([name, rarity, icon], i) => {
  const x = (i % cols) * CELL_W;
  const y = 70 + Math.floor(i / cols) * CELL_H;
  const big = itemFrameSvg(icon, rarity, 128);
  const small = itemFrameSvg(icon, rarity, 32);
  parts.push(`<svg x="${x + 26}" y="${y}" width="128" height="128">${big}</svg>`);
  parts.push(`<svg x="${x + 170}" y="${y + 48}" width="32" height="32">${small}</svg>`);
  parts.push(`<text x="${x + 90}" y="${y + 160}" font-family="Poppins" font-weight="600" font-size="17" fill="#e8e8f0" text-anchor="middle">${name}</text>`);
  parts.push(`<text x="${x + 90}" y="${y + 184}" font-family="Poppins" font-size="14" fill="#9aa0b4" text-anchor="middle">${rarity} · ${icon}</text>`);
});
const sheet = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="100%" height="100%" fill="#2b2d31"/>
  <text x="24" y="44" font-family="Poppins" font-weight="700" font-size="24" fill="#ffffff">Item art samples: game-icons.net on rarity frames (card size, and emoji size beside it)</text>
  ${parts.join('\n  ')}
</svg>`;
const fonts = ['Poppins-Regular.ttf', 'Poppins-SemiBold.ttf', 'Poppins-Bold.ttf'].map((f) => join(__dirname, '..', '..', 'assets', 'fonts', f));
const png = new Resvg(sheet, { font: { fontFiles: fonts, loadSystemFonts: false, defaultFontFamily: 'Poppins' } }).render().asPng();
writeFileSync(process.argv[2] ?? 'items-preview.png', png);
console.log(`${W}×${H}, ${(png.length / 1024).toFixed(0)} KB`);
