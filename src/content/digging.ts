import type { Rarity } from './rarity';

/** /dig — a 3×3 plot with one buried treasure. Each dig says whether you're getting warm. */

export const gridSize = 3;

export interface Treasure {
  id: string;
  name: string;
  emoji: string;
  rarity: Rarity;
  /** Digging area (content/skills.ts); 1 = the Beach. */
  area?: number;
  /** Collection book page (content/collection.ts): fossils go on their own page. */
  page?: 'fossils';
}

export const treasures: readonly Treasure[] = [
  { id: 'dig_bottle', name: 'Old Bottle', emoji: '🍾', rarity: 'common' },
  { id: 'dig_arrowhead', name: 'Arrowhead', emoji: '🗿', rarity: 'uncommon' },
  { id: 'dig_fossil', name: 'Fossil', emoji: '🦴', rarity: 'rare' },
  { id: 'dig_vase', name: 'Ancient Vase', emoji: '🏺', rarity: 'epic' },
  { id: 'dig_chest', name: 'Pirate Chest', emoji: '🧰', rarity: 'legendary' },
  { id: 'dig_crown', name: 'Crown of Oct', emoji: '👑', rarity: 'mythic' },
  // Old Town (area 2)
  { id: 'dig_pipe', name: 'Clay Pipe', emoji: '🪈', rarity: 'common', area: 2 },
  { id: 'dig_key', name: 'Rusty Key', emoji: '🗝️', rarity: 'uncommon', area: 2 },
  { id: 'dig_spoon', name: 'Silver Spoon', emoji: '🥄', rarity: 'rare', area: 2 },
  { id: 'dig_compass', name: 'Pocket Compass', emoji: '🧭', rarity: 'epic', area: 2 },
  { id: 'dig_seal', name: 'Royal Seal', emoji: '📜', rarity: 'legendary', area: 2 },
  // Desert Ruins (area 3): fossils
  { id: 'fos_tooth', name: 'Shark Tooth', emoji: '🦷', rarity: 'common', area: 3, page: 'fossils' },
  { id: 'fos_shell', name: 'Spiral Shell', emoji: '🐚', rarity: 'common', area: 3, page: 'fossils' },
  { id: 'fos_trilobite', name: 'Trilobite', emoji: '🪲', rarity: 'uncommon', area: 3, page: 'fossils' },
  { id: 'fos_wood', name: 'Petrified Wood', emoji: '🪵', rarity: 'uncommon', area: 3, page: 'fossils' },
  { id: 'fos_claw', name: 'Raptor Claw', emoji: '🦖', rarity: 'rare', area: 3, page: 'fossils' },
  { id: 'fos_egg', name: 'Dinosaur Egg', emoji: '🥚', rarity: 'rare', area: 3, page: 'fossils' },
  { id: 'fos_amber', name: 'Amber Mosquito', emoji: '🟠', rarity: 'epic', area: 3, page: 'fossils' },
  { id: 'fos_archaeo', name: 'Archaeopteryx', emoji: '🪶', rarity: 'epic', area: 3, page: 'fossils' },
  { id: 'fos_raptor', name: 'Raptor Skeleton', emoji: '🦴', rarity: 'legendary', area: 3, page: 'fossils' },
  { id: 'fos_trex', name: 'T. rex Skull', emoji: '🦖', rarity: 'legendary', area: 3, page: 'fossils' },
  // Glacier (area 4): fossils
  { id: 'fos_fern', name: 'Frozen Fern', emoji: '🌿', rarity: 'uncommon', area: 4, page: 'fossils' },
  { id: 'fos_spearhead', name: 'Stone Spearhead', emoji: '🗿', rarity: 'uncommon', area: 4, page: 'fossils' },
  { id: 'fos_bearskull', name: 'Cave Bear Skull', emoji: '💀', rarity: 'rare', area: 4, page: 'fossils' },
  { id: 'fos_horn', name: 'Woolly Rhino Horn', emoji: '🦏', rarity: 'rare', area: 4, page: 'fossils' },
  { id: 'fos_beetle', name: 'Frozen Beetle', emoji: '🪲', rarity: 'epic', area: 4, page: 'fossils' },
  { id: 'fos_plesiosaur', name: 'Plesiosaur', emoji: '🦕', rarity: 'epic', area: 4, page: 'fossils' },
  { id: 'fos_fang', name: 'Sabre-tooth Fang', emoji: '🦷', rarity: 'epic', area: 4, page: 'fossils' },
  { id: 'fos_mammoth', name: 'Mammoth Tusk', emoji: '🦣', rarity: 'legendary', area: 4, page: 'fossils' },
  { id: 'fos_sabreskull', name: 'Sabre-tooth Skull', emoji: '💀', rarity: 'legendary', area: 4, page: 'fossils' },
  { id: 'fos_wyrm', name: 'Frost Wyrm Skull', emoji: '🐉', rarity: 'mythic', area: 4, page: 'fossils' },
  // Sunken City (area 5)
  { id: 'dig_doubloon', name: 'Gold Doubloon', emoji: '🪙', rarity: 'rare', area: 5 },
  { id: 'dig_goblet', name: 'Jeweled Goblet', emoji: '🏆', rarity: 'epic', area: 5 },
  { id: 'dig_siren', name: 'Siren Statue', emoji: '🗿', rarity: 'legendary', area: 5 },
  { id: 'dig_trident', name: 'Trident of Tides', emoji: '🔱', rarity: 'legendary', area: 5 },
  { id: 'dig_chart', name: "Oct's Sea Chart", emoji: '🗺️', rarity: 'mythic', area: 5 },
];

export const treasureRarityWeights: Record<Rarity, number> = {
  common: 50, uncommon: 28, rare: 14, epic: 6, legendary: 1.8, mythic: 0.2,
};
export const digLuckPerPoint = 0.35;

/** Treasure sell price; the shovel's value multiplier is paid on top as an appraisal bonus. */
export const treasureValue: Record<Rarity, number> = {
  common: 60, uncommon: 160, rare: 460, epic: 1_400, legendary: 5_000, mythic: 21_000,
};

/** What an ordinary (non-treasure) square holds. */
export const squareOdds = {
  coins: 0.45,
  junk: 0.15,
  // the rest is plain dirt
  coinRange: [18, 50] as const,
  junk_items: ['dig_worm', 'dig_cap'] as const,
};
