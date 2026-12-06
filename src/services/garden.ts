import { cropOfSeed, getCrop, gardenRules, giantRules, hybridChance, hybridOf, neighbours, seedId, tideRules } from '../content/garden';
import { getItem } from '../content/items';
import { plotOf, readyAtFor, rollGiant, rollHarvest, rollTideHarvest, wateredReadyAt, type Plot } from '../game/garden';
import { levelOf } from '../game/skills';
import { EconomyError, UserError } from '../lib/errors';
import { chance } from '../lib/rng';
import { apply, getProfile, type Profile } from './economy';
import { noteUse } from './commandStats';
import { unlockLevel } from './progression';

/**
 * The garden (content/garden.ts): garden beds (a 3-wide grid, 2–6 beds) and, from Fishing 10, the two
 * tide pool beds. Plant, water, harvest, buy beds. Each change saves the whole garden in one update,
 * guarded by a version number so two changes can't overwrite each other.
 */
export type Area = 'land' | 'tide';

type SlotDoc = { crop: string | null; plantedAt: Date | null; readyAt: Date | null; watered: boolean; ping: boolean; reminded: boolean; giantKg: number | null };
const EMPTY: SlotDoc = { crop: null, plantedAt: null, readyAt: null, watered: false, ping: false, reminded: false, giantKg: null };

type GardenSource = Pick<Profile, 'garden'> & Partial<Pick<Profile, 'skills'>>;

/** Tide pool beds: 2 once Fishing reaches 10, else none. */
export const tideBeds = (p: GardenSource): number => (levelOf(p as never, 'fish') >= tideRules.fishingLevel ? tideRules.beds : 0);
const bedCount = (p: GardenSource, area: Area): number => (area === 'tide' ? tideBeds(p) : p.garden?.plots ?? gardenRules.startPlots);

function slotsOf(p: GardenSource, area: Area): SlotDoc[] {
  const raw = ((area === 'tide' ? p.garden?.tide : p.garden?.slots) ?? []) as unknown as (Partial<SlotDoc> | null)[];
  return Array.from({ length: bedCount(p, area) }, (_, i) => ({ ...EMPTY, ...(raw[i] ?? {}) }));
}

export function plotsOf(p: GardenSource, now = Date.now(), area: Area = 'land'): Plot[] {
  return slotsOf(p, area).map((s, i) => plotOf(s, i, now));
}

/** Saves the garden in one update, only if nobody changed it since `p` was read. */
function gardenChange(p: GardenSource, change: { land?: SlotDoc[]; tide?: SlotDoc[]; plots?: number; set?: Record<string, unknown> }) {
  const v = p.garden?.v ?? 0;
  return {
    set: {
      ...(change.land ? { 'garden.slots': change.land } : {}),
      ...(change.tide ? { 'garden.tide': change.tide } : {}),
      ...(change.plots ? { 'garden.plots': change.plots } : {}),
      ...change.set,
      'garden.v': v + 1,
    },
    where: { 'garden.v': v === 0 ? { $in: [null, 0] } : v },
  };
}

function checkLevel(p: Profile): void {
  if (unlockLevel(p) < gardenRules.level) throw new UserError(`The garden opens at adventurer level ${gardenRules.level}.`);
}

const conflict = (err: unknown): never => {
  if (err instanceof EconomyError) throw new UserError(err.code === 'CONFLICT' ? 'Your garden changed. Try again.' : "You can't afford that.");
  throw err;
};

/** Plants a crop in the first empty bed of its area (tide crops in the tide pool): a seed you own, or a bought one. */
export async function plant(userId: string, cropId: string, index?: number, guildId?: string | null): Promise<{ plot: number; bought: boolean; area: Area }> {
  const crop = getCrop(cropId) ?? cropOfSeed(cropId);
  if (!crop || crop.hybrid) throw new UserError("I don't know that seed.");
  const p = await getProfile(userId);
  checkLevel(p);
  const area: Area = crop.tide ? 'tide' : 'land';
  if (area === 'tide' && !tideBeds(p)) throw new UserError(`The tide pool opens at Fishing ${tideRules.fishingLevel}.`);
  const plots = plotsOf(p, Date.now(), area);
  const target = index ?? plots.find((x) => x.state === 'empty')?.index;
  if (target === undefined || !plots[target] || plots[target]!.state !== 'empty') {
    throw new UserError(area === 'tide' ? 'No empty tide pool bed. Harvest one first.' : 'No empty bed. Harvest one first, or buy another bed.');
  }
  const owned = ((p.inventory ?? {}) as Record<string, number>)[seedId(crop)] ?? 0;
  const now = new Date();
  const slots = slotsOf(p, area);
  // A giant is decided at planting, so it shows on the card when it's ready
  slots[target] = { ...EMPTY, crop: crop.id, plantedAt: now, readyAt: readyAtFor(crop, now.getTime()), giantKg: rollGiant(crop) };
  try {
    await apply(userId, {
      ...(owned > 0 ? { items: { [seedId(crop)]: -1 } } : { wallet: -crop.seedPrice }),
      ...gardenChange(p, { [area]: slots }),
    }, { source: 'garden.plant', meta: { crop: crop.id } });
  } catch (err) {
    conflict(err);
  }
  noteUse('garden.plant', { userId, guildId });
  return { plot: target, bought: owned <= 0, area };
}

/** Waters every growing garden crop that hasn't been watered: time left −20%. (The tide pool needs no water.) */
export async function waterAll(userId: string, guildId?: string | null): Promise<number> {
  const p = await getProfile(userId);
  const now = Date.now();
  const dry = plotsOf(p, now).filter((x) => x.state === 'growing' && !x.watered);
  if (!dry.length) throw new UserError('Nothing to water right now.');
  const slots = slotsOf(p, 'land');
  for (const x of dry) slots[x.index] = { ...slots[x.index]!, readyAt: wateredReadyAt(x.readyAt!, now), watered: true };
  try {
    await apply(userId, gardenChange(p, { land: slots }), { source: 'garden.water' });
  } catch (err) {
    conflict(err);
  }
  noteUse('garden.water', { userId, guildId });
  return dry.length;
}

export interface HarvestResult {
  plots: number; items: Record<string, number>; coins: number; shinies: string[]; bugs: string[]; wilted: number;
  hybrids: string[]; giants: { crop: string; kg: number; best: boolean }[];
}

/** Harvests every ready or wilted bed, garden and tide pool, at once. */
export async function harvestAll(userId: string, guildId?: string | null): Promise<HarvestResult> {
  const p = await getProfile(userId);
  const now = Date.now();
  const land = plotsOf(p, now, 'land');
  const tide = plotsOf(p, now, 'tide');
  const ripeLand = land.filter((x) => x.state === 'ready' || x.state === 'wilted');
  const ripeTide = tide.filter((x) => x.state === 'ready' || x.state === 'wilted');
  if (!ripeLand.length && !ripeTide.length) throw new UserError('Nothing is ready yet.');
  const out: HarvestResult = { plots: ripeLand.length + ripeTide.length, items: {}, coins: 0, shinies: [], bugs: [], wilted: 0, hybrids: [], giants: [] };
  const found: string[] = [];
  const add = (items: Record<string, number>) => { for (const [id, q] of Object.entries(items)) out.items[id] = (out.items[id] ?? 0) + q; };
  let best = p.garden?.giant?.score ?? 0;
  let bestSet: Record<string, unknown> | null = null;

  for (const x of ripeLand) {
    const crop = x.crop!;
    const wilted = x.state === 'wilted';
    const h = rollHarvest(crop, wilted);
    // Hybrids: a fresh crop next to its partner becomes the hybrid now and then (instead of the crop)
    const partner = wilted ? null : neighbours(x.index, land.length).map((n) => land[n]!.crop?.id).map((id) => (id ? hybridOf(crop.id, id) : null)).find(Boolean) ?? null;
    if (partner && !h.shiny && chance(hybridChance)) {
      h.items[crop.id] = (h.items[crop.id] ?? 1) - 1;
      if (!h.items[crop.id]) delete h.items[crop.id];
      h.items[partner] = (h.items[partner] ?? 0) + 1;
      out.hybrids.push(partner);
      noteUse('garden.hybrid', { userId, guildId });
    }
    // Giants pay 2× (on top of the crop) and can set your best
    if (x.giantKg && !wilted) {
      out.coins += Math.round(crop.sellPrice * (giantRules.payMult - 1));
      const score = Math.round((x.giantKg / crop.kg) * 100);
      const isBest = score > best;
      if (isBest) {
        best = score;
        bestSet = { 'garden.giant.crop': crop.id, 'garden.giant.kg': x.giantKg, 'garden.giant.score': score };
      }
      out.giants.push({ crop: crop.id, kg: x.giantKg, best: isBest });
      noteUse('garden.giant', { userId, guildId });
    }
    add(h.items);
    out.coins += h.coins;
    if (h.shiny) out.shinies.push(crop.id);
    if (h.bug) out.bugs.push(h.bug);
    if (wilted) {
      out.wilted++;
      found.push(crop.id);
    }
  }
  for (const x of ripeTide) {
    const h = rollTideHarvest(x.crop!, x.state === 'wilted');
    add(h.items);
    out.coins += h.coins;
    if (h.shiny) out.shinies.push(x.crop!.id);
    if (h.wilted) {
      out.wilted++;
      found.push(x.crop!.id);
    }
  }
  const landSlots = slotsOf(p, 'land');
  for (const x of ripeLand) landSlots[x.index] = { ...EMPTY };
  const tideSlots = slotsOf(p, 'tide');
  for (const x of ripeTide) tideSlots[x.index] = { ...EMPTY };
  try {
    await apply(userId, {
      wallet: out.coins || undefined,
      items: out.items,
      addToSet: found.length ? { 'book.found': found } : undefined,
      ...gardenChange(p, { land: landSlots, ...(ripeTide.length ? { tide: tideSlots } : {}), set: bestSet ?? undefined }),
    }, { source: 'garden', meta: { plots: out.plots } });
  } catch (err) {
    conflict(err);
  }
  for (let i = 0; i < out.plots; i++) noteUse('garden.harvest', { userId, guildId });
  return out;
}

/** Buys the next garden bed (3–6). */
export async function buyPlot(userId: string, guildId?: string | null): Promise<number> {
  const p = await getProfile(userId);
  checkLevel(p);
  const have = p.garden?.plots ?? gardenRules.startPlots;
  const price = gardenRules.plotPrices[have - gardenRules.startPlots];
  if (price === undefined) throw new UserError('You have every bed.');
  try {
    await apply(userId, { wallet: -price, ...gardenChange(p, { land: [...slotsOf(p, 'land'), { ...EMPTY }], plots: have + 1 }) }, { source: 'garden.plot', meta: { plot: have + 1 } });
  } catch (err) {
    conflict(err);
  }
  noteUse('garden.plot', { userId, guildId });
  return have + 1;
}

export const nextPlotPrice = (p: Pick<Profile, 'garden'>): number | null => gardenRules.plotPrices[(p.garden?.plots ?? gardenRules.startPlots) - gardenRules.startPlots] ?? null;

/** The cheapest crop you own (for feeding your pet). */
export function cheapestCrop(p: Pick<Profile, 'inventory'>): string | null {
  const inv = (p.inventory ?? {}) as Record<string, number>;
  const owned = Object.keys(inv).filter((id) => inv[id]! > 0 && getItem(id)?.type === 'crop');
  return owned.sort((a, b) => (getItem(a)!.sellPrice - getItem(b)!.sellPrice))[0] ?? null;
}

/** "Ping me when ready": a ping for every growing crop (garden and tide pool) that hasn't one, or cancels them all. */
export async function setGardenPing(userId: string, on: boolean, guildId?: string | null): Promise<number> {
  const p = await getProfile(userId);
  const now = Date.now();
  let n = 0;
  const flip = (slots: SlotDoc[]) => slots.map((x, i) => {
    const state = plotOf(x, i, now).state;
    if (on && state === 'growing' && !x.ping) { n++; return { ...x, ping: true, reminded: false }; }
    if (!on && x.ping) { n++; return { ...x, ping: false }; }
    return x;
  });
  const land = flip(slotsOf(p, 'land'));
  const tide = flip(slotsOf(p, 'tide'));
  if (!n) throw new UserError(on ? 'Nothing growing to ping you about.' : 'No pings to cancel.');
  try {
    await apply(userId, gardenChange(p, { land, tide }), { source: 'garden.ping' });
  } catch (err) {
    conflict(err);
  }
  if (on) noteUse('remind.ping.garden', { userId, guildId });
  return n;
}
