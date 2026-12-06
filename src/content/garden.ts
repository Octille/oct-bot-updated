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
  /** A normal crop's weight; giants are 3–10× this. */
  kg: number;
  /** Tide pool crops (Fishing 10) grow only in the tide pool, and pay mostly in sea materials. */
  tide?: boolean;
  /** Hybrids (secret until found) only come from harvesting next to their partner; they can't be planted. */
  hybrid?: boolean;
}

const crop = (key: string, name: string, emoji: string, rarity: Rarity, growHours: number, seedPrice: number, sellPrice: number, kg = 1, extra: Partial<Crop> = {}): Crop =>
  ({ id: `crop_${key}`, name, emoji, rarity, growHours, seedPrice, sellPrice, kg, ...extra });

export const crops: readonly Crop[] = [
  crop('carrot', 'Carrot', '🥕', 'common', 1, 200, 290, 0.15),
  crop('cabbage', 'Cabbage', '🥬', 'common', 1, 200, 290, 1.2),
  crop('garlic', 'Garlic', '🧄', 'common', 1, 200, 290, 0.06),
  crop('strawberry', 'Strawberry', '🍓', 'common', 1, 200, 290, 0.02),
  crop('potato', 'Potato', '🥔', 'uncommon', 4, 800, 1_150, 0.25),
  crop('tomato', 'Tomato', '🍅', 'uncommon', 4, 800, 1_150, 0.15),
  crop('corn', 'Corn', '🌽', 'uncommon', 4, 800, 1_150, 0.3),
  crop('chili', 'Chili Pepper', '🌶️', 'uncommon', 4, 800, 1_150, 0.02),
  crop('pumpkin', 'Pumpkin', '🎃', 'rare', 8, 2_000, 2_700, 8),
  crop('watermelon', 'Watermelon', '🍉', 'rare', 8, 2_000, 2_700, 6),
  crop('sunflower', 'Sunflower', '🌻', 'rare', 8, 2_000, 2_700, 0.5),
  crop('grapes', 'Grapes', '🍇', 'rare', 8, 2_000, 2_700, 0.5),
  crop('pineapple', 'Pineapple', '🍍', 'epic', 24, 5_000, 7_000, 1.5),
  crop('lotus', 'Lotus', '🪷', 'epic', 24, 5_000, 7_000, 0.3),
  crop('glowcap', 'Glowcap Mushroom', '🍄', 'legendary', 24, 5_000, 7_000, 0.1),
  crop('goldapple', 'Golden Apple', '🍎', 'legendary', 24, 5_000, 7_000, 0.25),
  // Tide pool (Fishing 10): mostly sea materials, little coin
  crop('kelp', 'Kelp', '🌿', 'common', 2, 100, 140, 0.5, { tide: true }),
  crop('seagrapes', 'Sea Grapes', '🫧', 'uncommon', 6, 300, 390, 0.2, { tide: true }),
  crop('coral', 'Coral', '🪸', 'rare', 12, 600, 680, 2, { tide: true }),
  crop('oyster', 'Pearl Oyster', '🦪', 'epic', 24, 1_200, 1_500, 0.4, { tide: true }),
  // Hybrids: secret until found (book), never planted
  crop('tomtato', 'Tomtato', '🍅', 'rare', 4, 0, 1_150, 0.3, { hybrid: true }),
  crop('firecorn', 'Firecorn', '🌽', 'rare', 4, 0, 1_150, 0.3, { hybrid: true }),
  crop('pumpmelon', 'Pumpmelon', '🎃', 'epic', 8, 0, 2_700, 9, { hybrid: true }),
  crop('grapeberry', 'Grapeberry', '🍇', 'rare', 1, 0, 290, 0.2, { hybrid: true }),
  crop('stinkleaf', 'Stinkleaf', '🥬', 'uncommon', 1, 0, 290, 1, { hybrid: true }),
  crop('sunlotus', 'Sunlotus', '🌻', 'epic', 8, 0, 2_700, 0.5, { hybrid: true }),
  crop('goldpine', 'Golden Pineapple', '🍍', 'legendary', 24, 0, 7_000, 2, { hybrid: true }),
  crop('moonbloom', 'Moonbloom', '🌙', 'legendary', 24, 0, 7_000, 0.2, { hybrid: true }),
];

/** Crops you can plant in the garden beds / the tide pool. */
export const landCrops = (): Crop[] => crops.filter((c) => !c.tide && !c.hybrid);
export const tideCrops = (): Crop[] => crops.filter((c) => c.tide);

/**
 * Hybrids: harvesting a crop next to its partner (left, right, above, below on the 3-wide grid) turns
 * it into the hybrid 5% of the time, instead of the normal crop. They sell for the lower partner's price.
 */
export const hybridPairs: readonly [string, string, string][] = [
  ['crop_tomato', 'crop_potato', 'crop_tomtato'],
  ['crop_corn', 'crop_chili', 'crop_firecorn'],
  ['crop_pumpkin', 'crop_watermelon', 'crop_pumpmelon'],
  ['crop_strawberry', 'crop_grapes', 'crop_grapeberry'],
  ['crop_cabbage', 'crop_garlic', 'crop_stinkleaf'],
  ['crop_sunflower', 'crop_lotus', 'crop_sunlotus'],
  ['crop_pineapple', 'crop_goldapple', 'crop_goldpine'],
  ['crop_glowcap', 'crop_lotus', 'crop_moonbloom'],
];
export const isHybrid = (id: string): boolean => crops.some((c) => c.id === id && c.hybrid);
/** The hybrid two crops make, if any. */
export function hybridOf(a: string, b: string): string | null {
  return hybridPairs.find(([x, y]) => (x === a && y === b) || (x === b && y === a))?.[2] ?? null;
}

/** The garden grid is 3 beds wide; the tide pool is its own column. */
export const GRID_COLS = 3;
export function neighbours(index: number, plots: number): number[] {
  const out: number[] = [];
  const col = index % GRID_COLS;
  if (col > 0) out.push(index - 1);
  if (col < GRID_COLS - 1 && index + 1 < plots) out.push(index + 1);
  if (index - GRID_COLS >= 0) out.push(index - GRID_COLS);
  if (index + GRID_COLS < plots) out.push(index + GRID_COLS);
  return out;
}

/** Giants: 1 in 200 garden crops grow huge (3–10× the normal weight) and pay 2×; the best one goes on the "Biggest giant" board. */
export const giantRules = { chance: 1 / 200, minMult: 3, maxMult: 10, payMult: 2 } as const;

/** A ready crop next to its partner becomes the hybrid this often. */
export const hybridChance = 0.05;

/** The tide pool: 2 beds, opened at Fishing 10. Harvests give sea materials (Shells and Scales; Flawless and shinies only from the 24 h Pearl Oyster). */
export const tideRules = { beds: 2, fishingLevel: 10, materials: { common: 1, fine: 1, flawless: 0 } as Record<string, number>, flawlessFrom: 24 } as const;

/** The seed item for a crop: `seed_carrot`. */
export const seedId = (c: Crop): string => c.id.replace(/^crop_/, 'seed_');
export const cropOfSeed = (id: string): Crop | undefined => crops.find((c) => !c.hybrid && seedId(c) === id);
export const getCrop = (id: string): Crop | undefined => crops.find((c) => c.id === id);

export const gardenRules = {
  /** Adventurer level to garden. */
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
