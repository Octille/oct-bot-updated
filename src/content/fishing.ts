import type { Rarity } from './rarity';

/** /fish — cast, wait for the bite, hit REEL in time. */

export interface FishSpecies {
  id: string;
  name: string;
  emoji: string;
  rarity: Rarity;
  /** Size range in kg; bigger catches are worth more. */
  kg: [number, number];
  /** Fishing area (content/skills.ts); 1 = the Pond, where every fish below without an area lives. */
  area?: number;
}

export const fishSpecies: readonly FishSpecies[] = [
  { id: 'fish_sardine', name: 'Sardine', emoji: '🐟', rarity: 'common', kg: [0.1, 0.3] },
  { id: 'fish_perch', name: 'Perch', emoji: '🐟', rarity: 'common', kg: [0.2, 1.2] },
  { id: 'fish_carp', name: 'Carp', emoji: '🐟', rarity: 'common', kg: [1, 6] },
  { id: 'fish_mackerel', name: 'Mackerel', emoji: '🐟', rarity: 'common', kg: [0.3, 1.5] },
  { id: 'fish_bass', name: 'Bass', emoji: '🐠', rarity: 'uncommon', kg: [1, 5] },
  { id: 'fish_trout', name: 'Rainbow Trout', emoji: '🐠', rarity: 'uncommon', kg: [0.5, 4] },
  { id: 'fish_catfish', name: 'Catfish', emoji: '🐠', rarity: 'uncommon', kg: [2, 20] },
  { id: 'fish_salmon', name: 'Salmon', emoji: '🐠', rarity: 'rare', kg: [3, 15] },
  { id: 'fish_puffer', name: 'Pufferfish', emoji: '🐡', rarity: 'rare', kg: [0.5, 3] },
  { id: 'fish_tuna', name: 'Bluefin Tuna', emoji: '🐟', rarity: 'rare', kg: [60, 250] },
  { id: 'fish_swordfish', name: 'Swordfish', emoji: '🗡️', rarity: 'epic', kg: [50, 200] },
  { id: 'fish_octopus', name: 'Octopus', emoji: '🐙', rarity: 'epic', kg: [3, 15] },
  { id: 'fish_shark', name: 'Great White', emoji: '🦈', rarity: 'epic', kg: [500, 1100] },
  { id: 'fish_koi', name: 'Golden Koi', emoji: '🎏', rarity: 'legendary', kg: [2, 12] },
  { id: 'fish_coelacanth', name: 'Coelacanth', emoji: '🦕', rarity: 'legendary', kg: [40, 90] },
  { id: 'fish_kraken', name: 'Oct, the Kraken', emoji: '🦑', rarity: 'mythic', kg: [900, 2500] },
  // River (area 2)
  { id: 'fish_minnow', name: 'Minnow', emoji: '🐟', rarity: 'common', kg: [0.01, 0.05], area: 2 },
  { id: 'fish_crayfish', name: 'Crayfish', emoji: '🦞', rarity: 'uncommon', kg: [0.05, 0.3], area: 2 },
  { id: 'fish_eel', name: 'River Eel', emoji: '🐍', rarity: 'rare', kg: [1, 6], area: 2 },
  { id: 'fish_pike', name: 'Pike', emoji: '🐟', rarity: 'epic', kg: [2, 20], area: 2 },
  { id: 'fish_sturgeon', name: 'Sturgeon', emoji: '🐟', rarity: 'legendary', kg: [20, 300], area: 2 },
  // Reef (area 3)
  { id: 'fish_clownfish', name: 'Clownfish', emoji: '🐠', rarity: 'uncommon', kg: [0.1, 0.25], area: 3 },
  { id: 'fish_seahorse', name: 'Seahorse', emoji: '🐠', rarity: 'rare', kg: [0.01, 0.05], area: 3 },
  { id: 'fish_turtle', name: 'Sea Turtle', emoji: '🐢', rarity: 'epic', kg: [70, 180], area: 3 },
  { id: 'fish_lionfish', name: 'Lionfish', emoji: '🐠', rarity: 'epic', kg: [0.5, 1.5], area: 3 },
  { id: 'fish_manta', name: 'Manta Ray', emoji: '🐟', rarity: 'legendary', kg: [500, 1500], area: 3 },
  // Deep Sea (area 4)
  { id: 'fish_crab', name: 'Giant Crab', emoji: '🦀', rarity: 'rare', kg: [5, 20], area: 4 },
  { id: 'fish_jellyfish', name: 'Jellyfish', emoji: '🪼', rarity: 'epic', kg: [1, 30], area: 4 },
  { id: 'fish_hammerhead', name: 'Hammerhead', emoji: '🦈', rarity: 'epic', kg: [200, 450], area: 4 },
  { id: 'fish_whale', name: 'Sperm Whale', emoji: '🐋', rarity: 'legendary', kg: [15000, 45000], area: 4 },
  { id: 'fish_nautilus', name: 'Nautilus', emoji: '🐚', rarity: 'legendary', kg: [0.5, 2], area: 4 },
  // Abyss (area 5)
  { id: 'fish_gulper', name: 'Gulper Eel', emoji: '🐍', rarity: 'rare', kg: [1, 4], area: 5 },
  { id: 'fish_vampsquid', name: 'Vampire Squid', emoji: '🦑', rarity: 'epic', kg: [0.3, 1], area: 5 },
  { id: 'fish_serpent', name: 'Sea Serpent', emoji: '🐉', rarity: 'legendary', kg: [300, 900], area: 5 },
  { id: 'fish_seadragon', name: 'Sea Dragon', emoji: '🐉', rarity: 'legendary', kg: [0.1, 0.5], area: 5 },
  { id: 'fish_leviathan', name: 'Leviathan', emoji: '🐋', rarity: 'mythic', kg: [50000, 90000], area: 5 },
];

/** Base rarity weights (Old Rod). Rod luck moves weight away from common. */
export const fishRarityWeights: Record<Rarity, number> = {
  common: 60, uncommon: 25, rare: 10, epic: 4, legendary: 0.9, mythic: 0.1,
};

/** Each point of rod luck multiplies every non-common weight by (1 + luck × this). */
export const luckPerPoint = 0.35;

/**
 * Base value per rarity — what the fish sells for from your inventory.
 * A catch is worth base × size (0.75×–1.5×) × the rod's value multiplier; everything above the
 * base is paid immediately as a fresh-catch bonus.
 */
export const fishValue: Record<Rarity, number> = {
  common: 50, uncommon: 150, rare: 600, epic: 2_000, legendary: 8_000, mythic: 40_000,
};

/** Milliseconds you get to hit REEL, by rarity (before the rod's bonus). Never below 1.2s. */
export const reelWindowMs: Record<Rarity, number> = {
  common: 2_500, uncommon: 2_000, rare: 1_600, epic: 1_400, legendary: 1_300, mythic: 1_200,
};

/** One-off rewards for catching a share of all species at least once. */
export const fishdexRewards: { percent: number; coins: number }[] = [
  { percent: 25, coins: 15_000 },
  { percent: 50, coins: 60_000 },
  { percent: 75, coins: 200_000 },
  { percent: 100, coins: 750_000 },
];

export const castWait = {
  /** Wait before the bite, in ms. */
  minMs: 1_000,
  maxMs: 4_000,
  /** Chance of a fake "nibble…" before the real bite (pressing then scares the fish). */
  fakeNibbleChance: 0.3,
} as const;
