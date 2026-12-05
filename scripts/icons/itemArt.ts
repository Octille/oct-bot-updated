/**
 * Item art (docs/ECONOMY-REWORK.md 9.2, 13.6): a game-icons.net icon (CC BY 3.0, @iconify-json/game-icons)
 * in white on a rounded square, its gradient in the item's rarity colour (content/rarity.ts).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

interface IconSet { icons: Record<string, { body: string; width?: number; height?: number }>; width?: number; height?: number }
let set: IconSet | null = null;
function icons(): IconSet {
  return (set ??= JSON.parse(readFileSync(join(__dirname, '..', '..', 'node_modules', '@iconify-json', 'game-icons', 'icons.json'), 'utf8')) as IconSet);
}

/** Frame colours per rarity: [top-left, bottom-right, border]. Matches content/rarity.ts hues. */
export const FRAME: Record<string, [string, string, string]> = {
  common: ['#9aa4ab', '#5d666d', '#c4cbd0'],
  uncommon: ['#3ed67f', '#1c8a4c', '#8ff0b6'],
  rare: ['#4aa8ef', '#1f5f9e', '#9bd0ff'],
  epic: ['#b66be0', '#6b2f91', '#dcb0f5'],
  legendary: ['#ffb43a', '#c06a00', '#ffd88f'],
  mythic: ['#ff5a4d', '#a3181b', '#ffaaa3'],
};

/** The icon on its rarity frame, as SVG markup sized `size`×`size`. */
export function itemFrameSvg(icon: string, rarity: string, size: number): string {
  const s = icons();
  const def = s.icons[icon];
  if (!def) throw new Error(`No game-icons icon "${icon}"`);
  const vb = def.width ?? s.width ?? 512;
  const [from, to, border] = FRAME[rarity] ?? FRAME.common!;
  const id = `g${icon.replace(/[^a-z0-9]/gi, '')}${rarity}${size}`;
  const pad = size * 0.16;
  const inner = size - pad * 2;
  const r = size * 0.2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs>
  <rect x="${size * 0.02}" y="${size * 0.02}" width="${size * 0.96}" height="${size * 0.96}" rx="${r}" fill="url(#${id})" stroke="${border}" stroke-width="${Math.max(1, size * 0.03)}"/>
  <g transform="translate(${pad + size * 0.012} ${pad + size * 0.02}) scale(${inner / vb})" color="#000000" opacity="0.28">${def.body}</g>
  <g transform="translate(${pad} ${pad}) scale(${inner / vb})" color="#ffffff">${def.body}</g>
</svg>`;
}
