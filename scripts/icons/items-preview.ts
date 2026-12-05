/**
 * A preview sheet of item icons on their rarity frames (art phase A, docs/ECONOMY-REWORK.md 13.6): each at
 * card size (128 px) and at Discord's emoji sizes (32 px, and ~22 px inline), on Discord's dark background,
 * plus a normal-vs-shiny pair.
 *   npx tsx scripts/icons/items-preview.ts <out.png>
 * Icons: game-icons.net (CC BY 3.0) through @iconify-json/game-icons.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import { itemFrameSvg } from './itemArt';

type Sample = [name: string, rarity: string, icon: string, shiny?: boolean];
const SAMPLES: Sample[] = [
  ['Sardine', 'common', 'double-fish'],
  ['Common Crate', 'common', 'wooden-crate'],
  ['Quartz', 'uncommon', 'crystal-cluster'],
  ['Salmon', 'rare', 'salmon'],
  ['Fossil', 'rare', 'ammonite'],
  ['Octopus', 'epic', 'octopus'],
  ['Ruby', 'epic', 'fire-gem'],
  ['Golden Koi', 'legendary', 'circling-fish'],
  ['Pirate Chest', 'legendary', 'open-treasure-chest'],
  ['Oct, the Kraken', 'mythic', 'giant-squid'],
];
const SHINY: Sample[] = [['Salmon', 'rare', 'salmon'], ['Shiny Salmon', 'rare', 'salmon', true]];

const CELL_W = 250;
const CELL_H = 220;
const cols = 5;
const top = 70;
const rows = Math.ceil(SAMPLES.length / cols);
const shinyTop = top + rows * CELL_H + 40;
const W = cols * CELL_W;
const H = shinyTop + CELL_H + 30;

const cell = (x: number, y: number, [name, rarity, icon, shiny]: Sample) => [
  `<svg x="${x + 16}" y="${y}" width="128" height="128">${itemFrameSvg(icon, rarity, 128, { shiny })}</svg>`,
  `<svg x="${x + 160}" y="${y + 20}" width="32" height="32">${itemFrameSvg(icon, rarity, 32, { shiny })}</svg>`,
  `<text x="${x + 176}" y="${y + 70}" font-family="Poppins" font-size="11" fill="#9aa0b4" text-anchor="middle">32 px</text>`,
  `<svg x="${x + 165}" y="${y + 84}" width="22" height="22">${itemFrameSvg(icon, rarity, 22, { shiny })}</svg>`,
  `<text x="${x + 176}" y="${y + 122}" font-family="Poppins" font-size="11" fill="#9aa0b4" text-anchor="middle">22 px</text>`,
  `<text x="${x + 80}" y="${y + 156}" font-family="Poppins" font-weight="600" font-size="17" fill="#e8e8f0" text-anchor="middle">${name}</text>`,
  `<text x="${x + 80}" y="${y + 178}" font-family="Poppins" font-size="13" fill="#9aa0b4" text-anchor="middle">${shiny ? 'shiny · ' : ''}${rarity}</text>`,
].join('');

const parts: string[] = [];
SAMPLES.forEach((s, i) => parts.push(cell((i % cols) * CELL_W, top + Math.floor(i / cols) * CELL_H, s)));
SHINY.forEach((s, i) => parts.push(cell(i * CELL_W, shinyTop, s)));
const legend = 'Frame style by rarity: common plain · uncommon thin border · rare double border · epic corner gems · legendary glow · mythic glow + sparkles';

const sheet = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="100%" height="100%" fill="#313338"/>
  <text x="20" y="32" font-family="Poppins" font-weight="700" font-size="21" fill="#ffffff">Item art v2: game-icons.net on rarity frames (card size; 32 px and 22 px emoji beside each)</text>
  <text x="20" y="56" font-family="Poppins" font-size="14" fill="#b5bac1">${legend}</text>
  ${parts.join('\n  ')}
  <text x="20" y="${shinyTop - 12}" font-family="Poppins" font-weight="600" font-size="16" fill="#ffffff">Shiny variant: rainbow edge + sparkles (any rarity)</text>
</svg>`;
const fonts = ['Poppins-Regular.ttf', 'Poppins-SemiBold.ttf', 'Poppins-Bold.ttf'].map((f) => join(__dirname, '..', '..', 'assets', 'fonts', f));
const png = new Resvg(sheet, { font: { fontFiles: fonts, loadSystemFonts: false, defaultFontFamily: 'Poppins' } }).render().asPng();
writeFileSync(process.argv[2] ?? 'items-preview.png', png);
console.log(`${W}×${H}, ${(png.length / 1024).toFixed(0)} KB`);
