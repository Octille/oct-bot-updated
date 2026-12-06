import type { Rarity } from './rarity';

/**
 * The garden (docs/ECONOMY-REWORK.md 3; phase 2 step 4, approved 2026-12-06). Plant a seed, come back
 * when it's grown, harvest. Every crop earns about the same per plot-hour, so short and long crops are
 * equally good; long ones suit people who check in less. Crops go on the Harvest page of /collection.
 */
export interface Crop {
  id: string;
  name: string;
  emoji: string;
  rarity: Rarity;
  growHours: number;
  seedPrice: number;
  sellPrice: number;
}

const crop = (key: string, name: string, emoji: string, rarity: Rarity, growHours: number, seedPrice: number, sellPrice: number): Crop =>
  ({ id: `crop_${key}`, name, emoji, rarity, growHours, seedPrice, sellPrice });

export const crops: readonly Crop[] = [
  crop('carrot', 'Carrot', '🥕', 'common', 1, 200, 290),
  crop('cabbage', 'Cabbage', '🥬', 'common', 1, 200, 290),
  crop('garlic', 'Garlic', '🧄', 'common', 1, 200, 290),
  crop('strawberry', 'Strawberry', '🍓', 'common', 1, 200, 290),
  crop('potato', 'Potato', '🥔', 'uncommon', 4, 800, 1_150),
  crop('tomato', 'Tomato', '🍅', 'uncommon', 4, 800, 1_150),
  crop('corn', 'Corn', '🌽', 'uncommon', 4, 800, 1_150),
  crop('chili', 'Chili Pepper', '🌶️', 'uncommon', 4, 800, 1_150),
  crop('pumpkin', 'Pumpkin', '🎃', 'rare', 8, 2_000, 2_700),
  crop('watermelon', 'Watermelon', '🍉', 'rare', 8, 2_000, 2_700),
  crop('sunflower', 'Sunflower', '🌻', 'rare', 8, 2_000, 2_700),
  crop('grapes', 'Grapes', '🍇', 'rare', 8, 2_000, 2_700),
  crop('pineapple', 'Pineapple', '🍍', 'epic', 24, 5_000, 7_000),
  crop('lotus', 'Lotus', '🪷', 'epic', 24, 5_000, 7_000),
  crop('glowcap', 'Glowcap Mushroom', '🍄', 'legendary', 24, 5_000, 7_000),
  crop('goldapple', 'Golden Apple', '🍎', 'legendary', 24, 5_000, 7_000),
];

/** The seed item for a crop: `seed_carrot`. */
export const seedId = (c: Crop): string => c.id.replace(/^crop_/, 'seed_');
export const cropOfSeed = (id: string): Crop | undefined => crops.find((c) => seedId(c) === id);
export const getCrop = (id: string): Crop | undefined => crops.find((c) => c.id === id);

export const gardenRules = {
  /** Account level to garden. */
  level: 3,
  startPlots: 2,
  /** Prices of plots 3–6. */
  plotPrices: [10_000, 25_000, 60_000, 150_000],
  /** Watering once cuts the time left by this share. */
  waterCut: 0.2,
  /** A ready crop waits this many times its grow time, then wilts to `wiltValue` of its value (never zero). */
  wiltAfter: 2,
  wiltValue: 0.5,
  /** Harvest extras (tuned to the income guard: garden + expeditions ≤ 6.5% of daily income). */
  extraCropChance: 0,
  seedBackChance: 0,
  bugChance: 0.05,
  /** One common crafting material per harvest. */
  materials: 1,
  /** Shiny crops: 1 in 50, on 8 h and 24 h crops only. */
  shinyChance: 1 / 50,
  shinyMinHours: 8,
  /** Seeds dropped by /search and /dig (common and uncommon seeds). */
  seedDropChance: 0.04,
} as const;
