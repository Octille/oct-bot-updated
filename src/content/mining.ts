import type { Rarity } from './rarity';
/** /mine — pick one of three tunnels. Each tunnel type trades safety for haul and gem chance. */

export const mineBase = { min: 80, max: 160 } as const;

export interface Ore {
  id: string;
  name: string;
  emoji: string;
  weight: number;
  mult: number;
  color: number;
}

export const ores: readonly Ore[] = [
  { id: 'coal', name: 'Coal', emoji: '🪨', weight: 60, mult: 1, color: 0x5c5c5c },
  { id: 'iron', name: 'Iron', emoji: '🔩', weight: 20, mult: 1.5, color: 0xb5b5b5 },
  { id: 'gold', name: 'Gold', emoji: '🟡', weight: 12, mult: 2.5, color: 0xffd700 },
  { id: 'diamond', name: 'Diamond', emoji: '💎', weight: 6, mult: 5, color: 0x00cfff },
  { id: 'amethyst', name: 'Amethyst', emoji: '🔮', weight: 2, mult: 10, color: 0x9b59b6 },
];

export interface Tunnel {
  id: string;
  name: string;
  emoji: string;
  hint: string;
  /** Chance the tunnel collapses. */
  caveIn: number;
  /** Haul multiplier when it doesn't. */
  haul: number;
  /** Chance of a gem on top of the ore. */
  gem: number;
}

export const tunnels: readonly Tunnel[] = [
  { id: 'safe', name: 'Old Shaft', emoji: '🪨', hint: 'Solid walls. Picked over, but safe.', caveIn: 0.02, haul: 0.9, gem: 0.01 },
  { id: 'damp', name: 'Flooded Passage', emoji: '💧', hint: 'Wet and slow. Decent iron down here.', caveIn: 0.05, haul: 1, gem: 0.02 },
  { id: 'glow', name: 'Glowing Crack', emoji: '✨', hint: 'Something sparkles in the dark.', caveIn: 0.1, haul: 1.1, gem: 0.1 },
  { id: 'rich', name: 'Rich Vein', emoji: '🟨', hint: 'Fresh rock, creaky supports.', caveIn: 0.12, haul: 1.35, gem: 0.03 },
  { id: 'deep', name: 'Deep Pit', emoji: '🕳️', hint: 'Nobody who went down came back poor... or at all.', caveIn: 0.2, haul: 1.7, gem: 0.06 },
];

/** A cave-in keeps this fraction of the haul and costs extra durability. */
export const caveIn = { haulKept: 0.25, extraDurability: 4 } as const;

/**
 * Gems found while mining (item ids in items.ts), weighted. `area` is the mining area (content/skills.ts);
 * the Quarry (area 1) has the first five, and each deeper area adds its own to them.
 */
export const gems: readonly { itemId: string; weight: number; area?: number }[] = [
  { itemId: 'gem_quartz', weight: 50 },
  { itemId: 'gem_emerald', weight: 25 },
  { itemId: 'gem_sapphire', weight: 15 },
  { itemId: 'gem_ruby', weight: 8 },
  { itemId: 'gem_octite', weight: 2 },
];

/** Gems from the deeper areas: their items (items.ts) are built from this list. Weight and price go by rarity. */
export interface AreaGem { id: string; name: string; emoji: string; rarity: Rarity; area: number; description: string }
export const areaGems: readonly AreaGem[] = [
  // Copper Caves (area 2)
  { id: 'gem_pyrite', name: 'Pyrite', emoji: '🟡', rarity: 'common', area: 2, description: "Fool's gold. Shiny, cheerful, nearly worthless." },
  { id: 'gem_malachite', name: 'Malachite', emoji: '🟢', rarity: 'uncommon', area: 2, description: 'Green bands, like rings in a tree.' },
  { id: 'gem_turquoise', name: 'Turquoise', emoji: '🔵', rarity: 'rare', area: 2, description: 'Sky blue with copper veins.' },
  { id: 'gem_azurite', name: 'Azurite', emoji: '💠', rarity: 'epic', area: 2, description: 'A deep blue that stains your fingers.' },
  { id: 'gem_copper', name: 'Native Copper', emoji: '🟫', rarity: 'legendary', area: 2, description: 'Pure copper, grown in the rock like a branch.' },
  // Crystal Grotto (area 3)
  { id: 'gem_amethyst', name: 'Amethyst', emoji: '🔮', rarity: 'uncommon', area: 3, description: 'Purple points from a cracked geode.' },
  { id: 'gem_topaz', name: 'Topaz', emoji: '🟠', rarity: 'rare', area: 3, description: 'Warm gold, cut into a teardrop by nature.' },
  { id: 'gem_opal', name: 'Opal', emoji: '🌈', rarity: 'epic', area: 3, description: 'Every colour at once, depending on how you hold it.' },
  { id: 'gem_aquamarine', name: 'Aquamarine', emoji: '💎', rarity: 'epic', area: 3, description: 'Clear as shallow sea water.' },
  { id: 'gem_starcrystal', name: 'Star Crystal', emoji: '✨', rarity: 'legendary', area: 3, description: 'Glows faintly, even in the dark.' },
  // Magma Depths (area 4)
  { id: 'gem_obsidian', name: 'Obsidian', emoji: '⬛', rarity: 'rare', area: 4, description: 'Volcanic glass with an edge like a razor.' },
  { id: 'gem_garnet', name: 'Garnet', emoji: '🔴', rarity: 'epic', area: 4, description: 'Dark red, still warm from the magma.' },
  { id: 'gem_fireopal', name: 'Fire Opal', emoji: '🔥', rarity: 'epic', area: 4, description: 'Flickers orange like a candle.' },
  { id: 'gem_sunstone', name: 'Sunstone', emoji: '☀️', rarity: 'legendary', area: 4, description: 'Glitters like a sunrise in your hand.' },
  { id: 'gem_magmaheart', name: 'Magma Heart', emoji: '❤️‍🔥', rarity: 'legendary', area: 4, description: 'It beats. Slowly. Best not to ask.' },
  // Void Rift (area 5)
  { id: 'gem_moonstone', name: 'Moonstone', emoji: '🌙', rarity: 'rare', area: 5, description: 'A pale glow that follows your eyes.' },
  { id: 'gem_voidshard', name: 'Void Shard', emoji: '🕳️', rarity: 'epic', area: 5, description: 'A piece of nothing, somehow heavy.' },
  { id: 'gem_blackpearl', name: 'Black Pearl', emoji: '⚫', rarity: 'legendary', area: 5, description: 'Found in rock, which pearls are not supposed to be.' },
  { id: 'gem_starmetal', name: 'Starmetal', emoji: '☄️', rarity: 'legendary', area: 5, description: 'Fell from the sky a very long time ago.' },
  { id: 'gem_octeye', name: "Oct's Eye", emoji: '👁️', rarity: 'mythic', area: 5, description: 'It looks back.' },
];

/** Area gems: how often each rarity turns up (relative to the Quarry's weights) and what it sells for. */
export const areaGemWeight: Record<Rarity, number> = { common: 40, uncommon: 30, rare: 15, epic: 6, legendary: 2, mythic: 0.5 };
export const areaGemPrice: Record<Rarity, number> = { common: 120, uncommon: 300, rare: 1_000, epic: 3_500, legendary: 15_000, mythic: 40_000 };

/** Every gem with its weight and area, the Quarry's first. */
export const allGems: readonly { itemId: string; weight: number; area: number }[] = [
  ...gems.map((g) => ({ ...g, area: 1 })),
  ...areaGems.map((g) => ({ itemId: g.id, weight: areaGemWeight[g.rarity], area: g.area })),
];
