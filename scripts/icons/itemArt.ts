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

/**
 * Our own simple glyphs (white fill on a 512 viewBox) where game-icons has nothing close. Named `oct-*`.
 * Swordfish: a fish with a long bill and a tall dorsal sail. Coelacanth: a chunky fish with fleshy
 * lobed fins and its three-lobed tail. Pike, sturgeon, lionfish and hammerhead: the area fish game-icons lacks.
 */
export const CUSTOM_BODY: Record<string, string> = {
  'oct-swordfish':
    '<path fill-rule="evenodd" d="M112 256C170 200 280 196 352 228L500 252L352 278C280 314 170 312 112 256Z M318 246a14 14 0 1 0 0.1 0Z"/>' +
    '<path d="M126 256L36 168L72 256L36 344Z"/>' +
    '<path d="M168 226C176 130 236 92 300 214Z"/>' +
    '<path d="M236 284L196 352L276 292Z"/>',
  // Pike: long and slim, a duck-bill snout, the dorsal fin far back by the tail
  'oct-pike':
    '<path fill-rule="evenodd" d="M70 256C130 220 300 212 420 234L500 250L420 270C300 294 130 292 70 256Z M432 244a11 11 0 1 0 0.1 0Z"/>' +
    '<path d="M86 256L22 196L46 256L22 316Z"/><path d="M118 236L152 184L196 232Z"/><path d="M126 276L160 322L200 282Z"/>',
  // Sturgeon: armoured back plates, a long upper tail lobe, whiskers under a pointed snout
  'oct-sturgeon':
    '<path fill-rule="evenodd" d="M96 256C156 212 330 206 432 236L498 264L432 278C330 304 156 300 96 256Z M446 248a10 10 0 1 0 0.1 0Z"/>' +
    '<path d="M108 256L18 162L66 262L40 318Z"/>' +
    '<path d="M168 224L184 196L200 222Z"/><path d="M222 216L238 188L254 214Z"/><path d="M276 212L292 184L308 212Z"/><path d="M330 214L346 186L362 216Z"/><path d="M384 222L400 196L414 226Z"/>' +
    '<rect x="432" y="276" width="10" height="34" rx="5"/><rect x="458" y="272" width="10" height="30" rx="5"/>',
  // Lionfish: a round body with a fan of long spines on top and fanned fins below
  'oct-lionfish':
    '<path fill-rule="evenodd" d="M150 290C170 222 290 208 380 240C430 258 446 290 420 316C380 352 250 360 190 340C160 330 146 312 150 290Z M392 272a13 13 0 1 0 0.1 0Z"/>' +
    '<path d="M160 290L76 236L100 290L76 344Z"/>' +
    '<path d="M196 236L150 92L222 226Z"/><path d="M236 222L214 64L262 216Z"/><path d="M278 214L284 56L304 214Z"/><path d="M318 216L352 70L340 222Z"/><path d="M352 226L414 104L370 236Z"/>' +
    '<path d="M260 340L176 452L230 448L270 352Z"/><path d="M300 344L282 470L334 456L318 346Z"/><path d="M336 338L388 446L414 420L354 330Z"/>',
  // Hammerhead, seen from above: the wide flat head, pectoral fins, a tail
  'oct-hammerhead':
    '<path fill-rule="evenodd" d="M126 72H386C406 72 420 86 420 104C420 122 406 132 386 132H126C106 132 92 122 92 104C92 86 106 72 126 72Z M128 102a12 12 0 1 0 0.1 0Z M384 102a12 12 0 1 0 0.1 0Z"/>' +
    '<path d="M256 120C306 170 304 300 256 420C208 300 206 170 256 120Z"/>' +
    '<path d="M236 214L130 300L238 262Z"/><path d="M276 214L382 300L274 262Z"/>' +
    '<path d="M256 396L196 486L256 452L316 486Z"/>',
  // Sperm whale: the big square head, a long body, tail flukes and a flipper
  'oct-whale':
    '<path fill-rule="evenodd" d="M96 262C140 214 232 196 330 196H438C470 196 490 220 490 252V300C490 330 468 348 438 348H300C214 348 146 326 96 286Z M430 244a11 11 0 1 0 0.1 0Z"/>' +
    '<path d="M108 270L30 196L56 272L26 346Z"/><path d="M318 340L284 410L364 346Z"/>',
  // River eel: a long body in two waves, with a round head
  'oct-eel':
    '<path d="M30 300C70 210 120 210 160 290S250 380 290 290S380 200 420 270" fill="none" stroke-width="70" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<path fill-rule="evenodd" d="M430 216a52 44 0 1 1 0.1 0Z M446 238a11 11 0 1 0 0.1 0Z"/>',
  // Python: a coiled spiral, head raised out of the coils
  'oct-python':
    '<path d="M262 300 L263 302 L263 303 L264 305 L264 307 L264 309 L264 311 L264 313 L264 315 L263 317 L263 319 L262 321 L261 324 L260 326 L259 328 L257 330 L256 331 L254 333 L252 335 L250 337 L248 338 L246 339 L244 341 L241 342 L239 343 L236 344 L233 344 L230 345 L227 345 L224 345 L221 345 L218 344 L215 344 L212 343 L209 342 L206 341 L203 339 L200 338 L198 336 L195 334 L192 332 L190 329 L187 327 L185 324 L183 321 L181 318 L180 314 L178 311 L177 307 L176 304 L175 300 L174 296 L174 292 L174 288 L174 284 L175 280 L175 276 L176 272 L178 268 L179 264 L181 260 L183 256 L185 252 L188 249 L191 245 L194 242 L197 239 L201 236 L205 233 L209 231 L213 229 L217 227 L222 225 L226 224 L231 222 L236 222 L241 221 L246 221 L251 221 L256 221 L261 222 L266 223 L272 225 L277 226 L281 228 L286 231 L291 234 L295 237 L300 240 L304 244 L308 248 L312 252 L315 256 L318 261 L321 266 L324 271 L326 277 L328 282 L330 288 L331 294 L332 300 L333 306 L333 312 L332 318 L332 325 L331 331 L329 337 L327 343 L325 349 L322 355 L319 361 L316 366 L312 371 L308 377 L303 382 L299 386 L293 391 L288 395 L282 398 L276 402 L270 405 L264 407 L257 409 L250 411 L243 413 L236 414 L229 414 L222 414 L214 414 L207 413 L200 411 L193 409 L186 407 L179 404 L172 401 L165 397 L159 393 L153 389 L147 384 L141 379 L136 373 L131 367 L126 360 L122 354 L118 347 L115 339 L112 332 L109 324 L107 316 L106 308 L105 300 L105 292 L105 283 L105 275 L106 267 L108 258 L110 250 L113 242 L116 234 L120 226 L124 219 L129 212 L134 205 L140 198 L146 192 L153 186 L160 180 L167 175 L175 170 L183 166 L191 162 L200 159 L209 156 L218 154 L227 152 L236 152 L245 151 L255 151 L264 152 L274 153 L283 155 L292 158 L301 161 L310 165 L319 169 L327 174 L336 180 L343 186 L351 192 L358 199 L365 207 L371 214 L377 223 L382 231 L386 240 L391 250 L394 259 L397 269 L399 279 L401 290 L402 300" fill="none" stroke-width="38" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<path d="M402 300C422 230 420 160 410 120" fill="none" stroke-width="38" stroke-linecap="round"/>' +
    '<path fill-rule="evenodd" d="M368 96C384 56 452 52 472 92C482 114 468 140 440 144L384 140C364 132 358 112 368 96Z M432 96a10 10 0 1 0 0.1 0Z"/>',
  // Amethyst: three crystal points on a lump of rock
  'oct-amethyst':
    '<path fill-rule="evenodd" d="M206 430V172L256 60L306 172V430Z M242 180L256 120L268 180Z"/>' +
    '<path d="M84 430L104 248L144 186L180 248L174 430Z"/><path d="M338 430L332 248L368 186L408 248L428 430Z"/>' +
    '<path d="M84 424H428L404 470H108Z"/>',
  'oct-coelacanth':
    '<path fill-rule="evenodd" d="M120 256C150 180 300 156 400 196C450 216 474 246 462 270C440 310 330 340 210 330C160 326 130 300 120 256Z M404 236a16 16 0 1 0 0.1 0Z"/>' +
    '<path d="M132 256L52 176L78 256L52 336Z"/><path d="M84 238L14 256L84 274Z"/>' +
    '<path d="M250 180L228 104L296 112L300 178Z"/>' +
    '<ellipse cx="190" cy="176" rx="20" ry="40" transform="rotate(-25 190 176)"/>' +
    '<ellipse cx="300" cy="352" rx="22" ry="48" transform="rotate(30 300 352)"/>' +
    '<ellipse cx="200" cy="350" rx="20" ry="42" transform="rotate(-20 200 350)"/>',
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
export function itemFrameSvg(icon: string, rarity: string, size: number, opts: { shiny?: boolean; pips?: number; silhouette?: boolean } = {}): string {
  if (opts.silhouette) return silhouetteSvg(icon, size);
  const s = icons();
  const def = CUSTOM_BODY[icon] ? { body: CUSTOM_BODY[icon]!, width: 512 } : s.icons[icon];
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
  // Tier pips (tools that share an icon): 1–5 dots on a dark pill along the bottom edge
  if (opts.pips) {
    const n = Math.min(5, opts.pips);
    const d = size * (small ? 0.075 : 0.04);
    const gap = d * (small ? 2.35 : 2.7);
    const w = (n - 1) * gap + d * 4;
    const cy = size - inset - size * (small ? 0.13 : 0.085);
    parts.push(`<rect x="${(size - w) / 2}" y="${cy - d * 2}" width="${w}" height="${d * 4}" rx="${d * 2}" fill="#000000" fill-opacity="0.6"/>`);
    for (let i = 0; i < n; i++) parts.push(`<circle cx="${size / 2 - ((n - 1) * gap) / 2 + i * gap}" cy="${cy}" r="${d}" fill="#ffffff"/>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><defs>${defs.join('')}</defs>${parts.join('')}</svg>`;
}

/**
 * A missing item in the collection book: a dark frame with the icon's shape a little lighter, so you can
 * guess what's missing without seeing its colours or rarity.
 */
function silhouetteSvg(icon: string, size: number): string {
  const def = CUSTOM_BODY[icon] ? { body: CUSTOM_BODY[icon]!, width: 512 } : icons().icons[icon];
  if (!def) throw new Error(`No game-icons icon "${icon}"`);
  const vb = def.width ?? 512;
  const inset = size * 0.03;
  const pad = size * 0.14;
  const k = (size - pad * 2) / vb;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">`
    + `<rect x="${inset}" y="${inset}" width="${size - inset * 2}" height="${size - inset * 2}" rx="${size * 0.2}" fill="#1e1f22" stroke="#3f4147" stroke-width="${Math.max(1, size * 0.02)}"/>`
    + `<g transform="translate(${pad} ${pad}) scale(${k})" fill="#4e5058" color="#4e5058" stroke="#4e5058">${def.body}</g></svg>`;
}
