import { bugFindChance, bugRarityWeights, bugs } from '../content/bugs';
import { crops, getCrop, gardenRules, giantRules, seedId, tideRules, type Crop } from '../content/garden';
import { materialId, MATERIALS } from '../content/materials';
import { rarities } from '../content/rarity';
import { shinyId } from '../content/collection';
import { chance, defaultRng, pick, weighted, type Rng } from '../lib/rng';

export interface Slot { crop?: string | null; plantedAt?: Date | null; readyAt?: Date | null; watered?: boolean | null; reminded?: boolean | null; ping?: boolean | null; giantKg?: number | null }
export type PlotState = 'empty' | 'growing' | 'ready' | 'wilted';

export interface Plot { index: number; crop: Crop | null; state: PlotState; readyAt: Date | null; wiltAt: Date | null; watered: boolean; plantedAt: Date | null; ping: boolean; giantKg: number | null }

const H = 3_600_000;

/** A plot's state now. A ready crop waits 2× its grow time, then wilts. */
export function plotOf(slot: Slot | null | undefined, index: number, now = Date.now()): Plot {
  const crop = slot?.crop ? getCrop(slot.crop) ?? null : null;
  if (!crop || !slot?.readyAt) return { index, crop: null, state: 'empty', readyAt: null, wiltAt: null, watered: false, plantedAt: null, ping: false, giantKg: null };
  const ready = new Date(slot.readyAt).getTime();
  const wilt = ready + crop.growHours * gardenRules.wiltAfter * H;
  const state: PlotState = now < ready ? 'growing' : now < wilt ? 'ready' : 'wilted';
  return { index, crop, state, readyAt: new Date(ready), wiltAt: new Date(wilt), watered: !!slot.watered, plantedAt: slot.plantedAt ? new Date(slot.plantedAt) : null, ping: !!slot.ping, giantKg: slot.giantKg ?? null };
}

/** When a crop planted now is ready. */
export const readyAtFor = (crop: Crop, now = Date.now()): Date => new Date(now + crop.growHours * H);

/** Watering cuts the time left by 20%. */
export const wateredReadyAt = (readyAt: Date, now = Date.now()): Date =>
  new Date(now + Math.max(0, readyAt.getTime() - now) * (1 - gardenRules.waterCut));

/** A random bug, weighted by rarity. */
export function rollBug(rng: Rng = defaultRng): string {
  const rarity = weighted(rarities, (r) => bugRarityWeights[r], rng);
  return pick(bugs.filter((b) => b.rarity === rarity), rng).id;
}

export interface Harvest { items: Record<string, number>; coins: number; shiny: boolean; bug: string | null; wilted: boolean }

/**
 * What a harvest gives: the crop (shiny 1 in 50 on 8 h and 24 h crops), sometimes a second one or the
 * seed back, one common material and sometimes a bug. A wilted crop is too far gone to keep: it pays
 * half its value in coins (never zero) and still counts for the Harvest page.
 */
export function rollHarvest(crop: Crop, wilted: boolean, rng: Rng = defaultRng): Harvest {
  const items: Record<string, number> = {};
  const add = (id: string, q = 1) => { items[id] = (items[id] ?? 0) + q; };
  let coins = 0;
  let shiny = false;
  if (wilted) coins = Math.round(crop.sellPrice * gardenRules.wiltValue);
  else {
    shiny = crop.growHours >= gardenRules.shinyMinHours && chance(gardenRules.shinyChance, rng);
    add(shiny ? shinyId(crop.id) : crop.id);
    if (chance(gardenRules.extraCropChance, rng)) add(crop.id);
    if (chance(gardenRules.seedBackChance, rng)) add(seedId(crop));
  }
  add(materialId(pick(MATERIALS, rng)), gardenRules.materials);
  const bug = chance(gardenRules.bugChance, rng) ? rollBug(rng) : null;
  if (bug) add(bug);
  return { items, coins, shiny, bug, wilted };
}

/**
 * Average profit of one harvest of a crop (sell value of what it gives, minus the seed), for BALANCE.md.
 * Shinies sell for 5×; materials and bugs at their sell price.
 */
export function expectedHarvestProfit(crop: Crop, materialValue = 5, bugValue = 150): number {
  const shinyBonus = crop.growHours >= gardenRules.shinyMinHours ? gardenRules.shinyChance * 4 * crop.sellPrice : 0;
  return crop.sellPrice + shinyBonus + gardenRules.extraCropChance * crop.sellPrice + gardenRules.seedBackChance * crop.seedPrice
    + gardenRules.materials * materialValue + gardenRules.bugChance * bugValue - crop.seedPrice;
}

/** Extra finds on /search and /dig: sometimes a bug (content/bugs.ts) or a common/uncommon seed. */
export function rollExtraFinds(kind: 'search' | 'dig', rng: Rng = defaultRng): string[] {
  const out: string[] = [];
  if (chance(bugFindChance[kind], rng)) out.push(rollBug(rng));
  if (chance(gardenRules.seedDropChance, rng)) out.push(seedId(pick(crops.filter((c) => c.growHours <= 4 && !c.tide && !c.hybrid), rng)));
  return out;
}

/** At planting: a giant's weight (1 in 200 garden crops), else null. Tide crops never grow giant. */
export function rollGiant(crop: Crop, rng: Rng = defaultRng): number | null {
  if (crop.tide || crop.hybrid || !chance(giantRules.chance, rng)) return null;
  const mult = giantRules.minMult + rng.next() * (giantRules.maxMult - giantRules.minMult);
  return Math.round(crop.kg * mult * 100) / 100;
}

/** A tide pool harvest: the crop (shiny 1 in 50 on 12 h+), plus sea materials (Shells and Scales). */
export function rollTideHarvest(crop: Crop, wilted: boolean, rng: Rng = defaultRng): Harvest {
  const items: Record<string, number> = {};
  const add = (id: string, q = 1) => { items[id] = (items[id] ?? 0) + q; };
  let coins = 0;
  let shiny = false;
  if (wilted) coins = Math.round(crop.sellPrice * gardenRules.wiltValue);
  else {
    shiny = crop.growHours >= tideRules.flawlessFrom && chance(gardenRules.shinyChance, rng);
    add(shiny ? shinyId(crop.id) : crop.id);
  }
  const sea = () => pick(['shells', 'scales'] as const, rng);
  for (const [grade, q] of Object.entries(tideRules.materials)) for (let i = 0; i < q; i++) add(materialId(sea(), grade as 'common' | 'fine' | 'flawless'));
  if (!wilted && crop.growHours >= tideRules.flawlessFrom) add(materialId(sea(), 'flawless'));
  return { items, coins, shiny, bug: null, wilted };
}

/** Average profit of one tide pool harvest (crop, shinies at 5×, sea materials), for BALANCE.md. */
export function expectedTideProfit(crop: Crop): number {
  const shiny = crop.growHours >= tideRules.flawlessFrom ? gardenRules.shinyChance * 4 * crop.sellPrice : 0;
  const mats = (tideRules.materials.common ?? 0) * 5 + (tideRules.materials.fine ?? 0) * 20 + (tideRules.materials.flawless ?? 0) * 80 + (crop.growHours >= tideRules.flawlessFrom ? 80 : 0);
  return crop.sellPrice - crop.seedPrice + shiny + mats;
}

/** Giants add this much to an average harvest of a crop (1 in 200 pays an extra 1×). */
export const expectedGiantBonus = (crop: Crop): number => (crop.tide || crop.hybrid ? 0 : giantRules.chance * (giantRules.payMult - 1) * crop.sellPrice);
