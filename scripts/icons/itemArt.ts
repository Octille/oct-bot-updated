/**
 * Item art (docs/ECONOMY-REWORK.md 9.2, 13.6): a game-icons.net icon (CC BY 3.0, @iconify-json/game-icons)
 * in white on a rounded square in the item's rarity colour (content/rarity.ts). Rarity also shows in the
 * frame's style, not only its colour (for colour-blind players):
 *   common plain · uncommon thin border · rare double border · epic corner gems · legendary soft glow ·
 *   mythic glow and sparkles. Shiny variants get a rainbow edge and a sparkle overlay.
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
  uncommon: ['#3ed67f', '#1c8a4c', '#a8f5c8'],
  rare: ['#4aa8ef', '#1f5f9e', '#b3dcff'],
  epic: ['#b66be0', '#6b2f91', '#e6c4f8'],
  legendary: ['#ffb43a', '#c06a00', '#ffe2a8'],
  mythic: ['#ff5a4d', '#a3181b', '#ffc0ba'],
};

/**
 * Simpler glyphs for emoji sizes (≤ 40 px), on a 512 viewBox, where the game-icons one turns to mush:
 * the crate is a thick box with one diagonal plank.
 */
const SMALL_BODY: Record<string, string> = {
  'wooden-crate': '<path fill-rule="evenodd" d="M48 48h416v416H48z M124 124v264h264V124z"/><path d="M124 316L316 124h72v72L196 388h-72z"/>',
};

const RAINBOW = ['#ff4d4d', '#ffb02e', '#fff04d', '#4dff88', '#4dc3ff', '#9d6bff', '#ff4dd2'];

/** A four-pointed sparkle centred at (x, y). */
const sparkle = (x: number, y: number, r: number, fill: string) =>
  `<path d="M${x} ${y - r}Q${x + r * 0.18} ${y - r * 0.18} ${x + r} ${y}Q${x + r * 0.18} ${y + r * 0.18} ${x} ${y + r}Q${x - r * 0.18} ${y + r * 0.18} ${x - r} ${y}Q${x - r * 0.18} ${y - r * 0.18} ${x} ${y - r}Z" fill="${fill}"/>`;

/** A small diamond-shaped gem centred at (x, y). */
const gem = (x: number, y: number, r: number, fill: string, edge: string) =>
  `<path d="M${x} ${y - r}L${x + r} ${y}L${x} ${y + r}L${x - r} ${y}Z" fill="${fill}" stroke="${edge}" stroke-width="${Math.max(0.6, r * 0.35)}"/>`;

/**
 * The icon on its rarity frame, as SVG markup sized `size`×`size`. Small sizes (emoji) keep the frame
 * style but drop details that would only be noise.
 */
export function itemFrameSvg(icon: string, rarity: string, size: number, opts: { shiny?: boolean } = {}): string {
  const s = icons();
  const def = s.icons[icon];
  if (!def) throw new Error(`No game-icons icon "${icon}"`);
  const small = size <= 40;
  const smallBody = small ? SMALL_BODY[icon] : undefined;
  const vb = smallBody ? 512 : (def.width ?? s.width ?? 512);
  const body = smallBody ?? def.body;
  const [from, to, border] = FRAME[rarity] ?? FRAME.common!;
  const id = `g${icon.replace(/[^a-z0-9]/gi, '')}${rarity}${size}${opts.shiny ? 's' : ''}`;
  const glow = rarity === 'legendary' || rarity === 'mythic';
  // Glowing frames sit a little inside the square so the glow fits
  const inset = size * (glow ? 0.07 : 0.03);
  const box = size - inset * 2;
  const r = size * 0.2;
  // The icon fills most of the square (more at emoji size), outlined so thin parts stay visible
  const pad = size * (small ? 0.1 : 0.14);
  const inner = size - pad * 2;
  const k = inner / vb;
  const strokeW = (small ? 0.6 : 1.0) / k;
  const iconBody = (color: string, extra = '') =>
    `<g transform="translate(${pad} ${pad}) scale(${k})" color="${color}" fill="${color}" stroke="${color}" stroke-width="${strokeW}" stroke-linejoin="round"${extra}>${body}</g>`;
  const defs: string[] = [
    `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient>`,
  ];
  const parts: string[] = [];
  if (glow) {
    defs.push(`<filter id="${id}glow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="${size * 0.045}"/></filter>`);
    parts.push(`<rect x="${inset}" y="${inset}" width="${box}" height="${box}" rx="${r}" fill="${border}" opacity="0.85" filter="url(#${id}glow)"/>`);
  }
  if (opts.shiny) {
    defs.push(`<linearGradient id="${id}rb" x1="0" y1="0" x2="1" y2="1">${RAINBOW.map((c, i) => `<stop offset="${i / (RAINBOW.length - 1)}" stop-color="${c}"/>`).join('')}</linearGradient>`);
  }
  // The frame: plain (common), thin border (uncommon), double border (rare), border (epic, legendary, mythic)
  const borderW = Math.max(1, size * (rarity === 'uncommon' ? 0.025 : 0.035));
  const edge = opts.shiny ? `url(#${id}rb)` : border;
  const edgeW = opts.shiny ? Math.max(2, size * 0.06) : borderW;
  parts.push(`<rect x="${inset}" y="${inset}" width="${box}" height="${box}" rx="${r}" fill="url(#${id})"${rarity === 'common' && !opts.shiny ? '' : ` stroke="${edge}" stroke-width="${edgeW}"`}/>`);
  if (rarity === 'rare' && !opts.shiny) {
    const gap = size * (small ? 0.09 : 0.075);
    parts.push(`<rect x="${inset + gap}" y="${inset + gap}" width="${box - gap * 2}" height="${box - gap * 2}" rx="${r * 0.7}" fill="none" stroke="${border}" stroke-width="${Math.max(1, size * 0.02)}" opacity="0.9"/>`);
  }
  // Icon, with a soft drop shadow at card size
  if (!small) parts.push(`<g transform="translate(${size * 0.012} ${size * 0.02})" opacity="0.28">${iconBody('#000000')}</g>`);
  parts.push(iconBody('#ffffff'));
  // Epic: a small gem in each corner, over the frame
  if (rarity === 'epic') {
    const c = inset + size * 0.1;
    const g = size * (small ? 0.085 : 0.06);
    for (const [x, y] of [[c, c], [size - c, c], [c, size - c], [size - c, size - c]] as const) parts.push(gem(x, y, g, '#f3d9ff', '#5a1f80'));
  }
  // Mythic: sparkles around the frame
  if (rarity === 'mythic' && !opts.shiny) {
    parts.push(sparkle(size * 0.86, size * 0.16, size * (small ? 0.13 : 0.1), '#fff6d6'));
    if (!small) parts.push(sparkle(size * 0.14, size * 0.84, size * 0.07, '#fff6d6'), sparkle(size * 0.9, size * 0.72, size * 0.045, '#ffffff'));
  }
  // Shiny: sparkles on top, whatever the rarity
  if (opts.shiny) {
    parts.push(sparkle(size * 0.8, size * 0.2, size * (small ? 0.15 : 0.11), '#ffffff'));
    if (!small) parts.push(sparkle(size * 0.2, size * 0.78, size * 0.07, '#ffffff'), sparkle(size * 0.66, size * 0.86, size * 0.045, '#fff8c4'));
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><defs>${defs.join('')}</defs>${parts.join('')}</svg>`;
}
