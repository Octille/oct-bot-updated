import { rarityInfo, type Rarity } from './rarity';

/**
 * OctBot's icon set: Tabler Icons (MIT, https://tabler.io/icons), outline style, stroke 2.5,
 * rendered to 64×64 PNGs and uploaded as application emojis (scripts/icons/build.ts + sync.ts).
 * Every screen asks for icons by key; if an icon isn't uploaded, the fallback emoji is shown.
 */

/** OctBot's brand colour (the blue in the avatar): embed side colour on every screen. */
export const BRAND = 0x6066ae;

/**
 * Icon colour variants. Each icon is rendered once per variant (except fixed-colour icons):
 *   brand — screen title icons only (lighter brand blue: 3.56:1 on light, 3.55:1 on dark)
 *   white — on green/blue buttons only, where the label is white too
 *   grey  — inline in embed text (Discord's muted text colour)
 */
export const ICON_VARIANTS = { brand: '#7f83be', white: '#ffffff', grey: '#80848e' } as const;
export type IconVariant = keyof typeof ICON_VARIANTS;
/** One-letter variant codes used in application emoji names. */
export const VARIANT_CODE: Record<IconVariant | 'fixed', string> = { brand: 'b', white: 'w', grey: 'g', fixed: 'c' };
export const ICON_STROKE = 2.5;

export interface IconDef {
  /** Tabler outline icon name. */
  tabler: string;
  /** Standard emoji shown if the application emoji is missing. */
  fallback: string;
  /** A fixed colour (rarity, badges): rendered once, used everywhere instead of the variants. */
  color?: string;
  /** Drawn by us instead of Tabler (the music progress bar pieces): a full 64×64 SVG. */
  svg?: string;
  /** Outline plus the same colour at 50% inside its shape (rarity gems and status icons only; everything else stays outline). */
  fill?: boolean;
}

const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

/**
 * Music progress bar pieces, drawn edge to edge so they tile: a rounded track (fill = brand, empty = grey)
 * with a round knob. The knob has start/end versions so no stub of track sticks out past the caps.
 */
export const BAR_COLORS = { fill: '#6066ae', knob: '#7f83be', track: '#4e5058' } as const;
const BAR_Y = 20;
const BAR_H = 24;
const barSvg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">${body}</svg>`;
const seg = (x: number, w: number, color: string, rounded = false) =>
  `<rect x="${x}" y="${BAR_Y}" width="${w}" height="${BAR_H}"${rounded ? ` rx="${BAR_H / 2}"` : ''} fill="${color}"/>`;
const knob = `<circle cx="32" cy="32" r="22" fill="${BAR_COLORS.knob}"/><circle cx="32" cy="32" r="8" fill="#ffffff" fill-opacity="0.9"/>`;
const bar = (fallback: string, body: string): IconDef => ({ tabler: '', fallback, color: 'custom', svg: barSvg(body) });

/** A solid dot in a region's map colour (src/lib/pixelMap.ts REGION_HEX), with the ink ring the map pins have. */
const dot = (color: string, fallback: string): IconDef => ({ tabler: '', fallback, color, svg: `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><circle cx="32" cy="32" r="21" fill="#1E1A2E"/><circle cx="32" cy="32" r="16.5" fill="${color}"/></svg>` });

const rarity = (r: Rarity, tabler: string, fallback: string): IconDef => ({ tabler, fallback, color: hex(rarityInfo[r].color), fill: true });

export const iconDefs = {
  // Money
  currency: { tabler: 'coins', fallback: '🪙' },
  wallet: { tabler: 'wallet', fallback: '👛' },
  bank: { tabler: 'building-bank', fallback: '🏦' },
  // Screen roots
  menu: { tabler: 'layout-grid', fallback: '🏠' },
  shop: { tabler: 'building-store', fallback: '🛒' },
  garden: { tabler: 'seedling', fallback: '🌱' },
  craft: { tabler: 'hammer', fallback: '🔨' },
  inventory: { tabler: 'backpack', fallback: '🎒' },
  jobs: { tabler: 'briefcase', fallback: '💼' },
  wardrobe: { tabler: 'shirt', fallback: '🎨' },
  fishdex: { tabler: 'book', fallback: '📘' },
  help: { tabler: 'help', fallback: '📖' },
  jail: { tabler: 'gavel', fallback: '🚔' },
  // Activities
  daily: { tabler: 'calendar-check', fallback: '☀️' },
  weekly: { tabler: 'calendar-week', fallback: '📦' },
  work: { tabler: 'briefcase', fallback: '💼' },
  mine: { tabler: 'pick', fallback: '⛏️' },
  fish: { tabler: 'fish-hook', fallback: '🎣' },
  hunt: { tabler: 'bow', fallback: '🏹' },
  dig: { tabler: 'shovel', fallback: '🪏' },
  search: { tabler: 'search', fallback: '🔍' },
  beg: { tabler: 'heart-handshake', fallback: '🙏' },
  crime: { tabler: 'spy', fallback: '🦹' },
  // Rarity (tinted; shapes also differ so they work without colour)
  // Common's grey is darkened a little so it stays visible on light mode
  common: { tabler: 'circle', fallback: '⚪', color: '#7f8c8d', fill: true },
  uncommon: rarity('uncommon', 'triangle', '🟢'),
  rare: rarity('rare', 'square', '🔵'),
  epic: rarity('epic', 'pentagon', '🟣'),
  legendary: rarity('legendary', 'hexagon', '🟠'),
  mythic: rarity('mythic', 'star', '🔴'),
  achievements: { tabler: 'trophy', fallback: '🏆' },
  prestige: { tabler: 'flame', fallback: '🔥' },
  rank: { tabler: 'chart-bar', fallback: '📊' },
  profile: { tabler: 'id-badge-2', fallback: '🪪' },
  casino: { tabler: 'cards', fallback: '🃏' },
  coinflip: { tabler: 'coin', fallback: '🪙' },
  slots: { tabler: 'cherry', fallback: '🎰' },
  blackjack: { tabler: 'poker-chip', fallback: '🂡' },
  highlow: { tabler: 'arrows-up-down', fallback: '↕️' },
  roulette: { tabler: 'diamond', fallback: '🎡' },
  crash: { tabler: 'rocket', fallback: '🚀' },
  rob: { tabler: 'run', fallback: '🏃' },
  heist: { tabler: 'lock-open', fallback: '🔓' },
  duel: { tabler: 'swords', fallback: '⚔️' },
  trade: { tabler: 'arrows-exchange', fallback: '🔁' },
  give: { tabler: 'gift', fallback: '🎁' },
  quests: { tabler: 'list-check', fallback: '📜' },
  leaderboard: { tabler: 'podium', fallback: '🏆' },
  reminder: { tabler: 'bell', fallback: '🔔' },
  raid: { tabler: 'sword', fallback: '⚔️' },
  goal: { tabler: 'target', fallback: '🎯' },
  drop: { tabler: 'parachute', fallback: '🪂' },
  pet: { tabler: 'paw', fallback: '🐾' },
  business: { tabler: 'building-store', fallback: '🏪' },
  season: { tabler: 'calendar-event', fallback: '📅' },
  season_gold: { tabler: 'trophy', fallback: '🏆', color: '#af810e' },
  season_top10: { tabler: 'medal', fallback: '🥈', color: '#7f83be' },
  season_top100: { tabler: 'award', fallback: '🎖️', color: '#7f83be' },
  // Monthly top.gg vote badge (content/votes.ts)
  badge_vote: { tabler: 'thumb-up', fallback: '🗳️', color: '#5865f2' },
  // Winter 2026 badge (content/winter.ts)
  badge_winter: { tabler: 'snowflake', fallback: '❄️', color: '#7fc8f8' },
  music: { tabler: 'music', fallback: '🎵' },
  tts: { tabler: 'microphone', fallback: '🎙️' },
  karaoke: { tabler: 'microphone-2', fallback: '🎤' },
  // Music panel transport buttons (grey icons on grey buttons, white on blue)
  mp_back: { tabler: 'player-skip-back', fallback: '⏮️' },
  mp_play: { tabler: 'player-play', fallback: '▶️' },
  mp_pause: { tabler: 'player-pause', fallback: '⏸️' },
  mp_next: { tabler: 'player-skip-forward', fallback: '⏭️' },
  mp_loop: { tabler: 'repeat', fallback: '🔁' },
  mp_loop1: { tabler: 'repeat-once', fallback: '🔂' },
  mp_shuffle: { tabler: 'arrows-shuffle', fallback: '🔀' },
  mp_stop: { tabler: 'player-stop', fallback: '⏹️' },
  mp_voldown: { tabler: 'volume-2', fallback: '🔉' },
  mp_volup: { tabler: 'volume-3', fallback: '🔊' },
  mp_queue: { tabler: 'playlist', fallback: '📜' },
  mp_controls: { tabler: 'adjustments', fallback: '🎛️' },
  // Music progress bar (see BAR_COLORS)
  bar_lf: bar('▰', seg(4, 74, BAR_COLORS.fill, true)),
  bar_f: bar('▰', seg(0, 64, BAR_COLORS.fill)),
  bar_k: bar('●', seg(0, 32, BAR_COLORS.fill) + seg(32, 32, BAR_COLORS.track) + knob),
  bar_ks: bar('●', seg(32, 32, BAR_COLORS.track) + knob),
  bar_ke: bar('●', seg(0, 32, BAR_COLORS.fill) + knob),
  bar_e: bar('▱', seg(0, 64, BAR_COLORS.track)),
  bar_re: bar('▱', seg(-14, 74, BAR_COLORS.track, true)),
  moderation: { tabler: 'shield-check', fallback: '🛡️' },
  roles: { tabler: 'tag', fallback: '🏷️' },
  ticket: { tabler: 'ticket', fallback: '🎫' },
  welcome: { tabler: 'confetti', fallback: '🎉' },
  settings: { tabler: 'settings', fallback: '⚙️' },
  afk: { tabler: 'zzz', fallback: '💤' },
  info: { tabler: 'info-circle', fallback: 'ℹ️', fill: true },
  avatar: { tabler: 'photo', fallback: '🖼️' },
  // Veteran badges (exclusive, see content/veteran.ts)
  badge_veteran: { tabler: 'shield', fallback: '🛡️', color: '#7f83be' },
  badge_elite: { tabler: 'shield-star', fallback: '🎖️', color: '#7f83be' },
  // Founder gold: 3.52:1 on light mode, 3.59:1 on dark mode
  badge_founder: { tabler: 'crown', fallback: '👑', color: '#af810e' },
  // The creator's badge, brand blue: 4.11:1 on light mode, 3.08:1 on dark mode
  badge_creator: { tabler: 'code', fallback: '💻', color: '#7076c8' },
  // Status
  success: { tabler: 'circle-check', fallback: '✅', fill: true },
  warning: { tabler: 'alert-triangle', fallback: '⚠️', fill: true },
  error: { tabler: 'circle-x', fallback: '❌', fill: true },
  locked: { tabler: 'lock', fallback: '🔒' },
  cooldown: { tabler: 'hourglass', fallback: '⏳' },
  // Oct's Island (/map): the title, the "you were here" pin (the map marker's red) and the four region dots
  map: { tabler: 'map-2', fallback: '🗺️' },
  here: { tabler: 'map-pin', fallback: '📍', color: '#c0424b' },
  region_fish: dot('#3bb7a8', '🔵'),
  region_mine: dot('#999fb4', '⚪'),
  region_hunt: dot('#77be55', '🟢'),
  region_dig: dot('#c98a26', '🟠'),
} satisfies Record<string, IconDef>;

export type IconKey = keyof typeof iconDefs;

/** Application emoji names: `oi_<key>_<variant>_<hash>`, so changed icons are re-uploaded under a new name. */
export const EMOJI_PREFIX = 'oi_';

/** Every (key, variant) image the set needs: fixed-colour icons once, the rest in each variant. */
export interface IconImage {
  key: IconKey;
  variant: IconVariant | 'fixed';
  color: string;
}

export function iconImages(): IconImage[] {
  return (Object.entries(iconDefs) as [IconKey, IconDef][]).flatMap(([key, def]): IconImage[] =>
    def.color
      ? [{ key, variant: 'fixed', color: def.color }]
      : (Object.keys(ICON_VARIANTS) as IconVariant[]).map((variant) => ({ key, variant, color: ICON_VARIANTS[variant] })));
}
