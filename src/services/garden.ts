import { cropOfSeed, getCrop, gardenRules, seedId } from '../content/garden';
import { getItem } from '../content/items';
import { plotOf, readyAtFor, rollHarvest, wateredReadyAt, type Plot } from '../game/garden';
import { EconomyError, UserError } from '../lib/errors';
import { apply, getProfile, type Profile } from './economy';
import { noteUse } from './commandStats';
import { unlockLevel } from './progression';

/** The garden (content/garden.ts): plant, water, harvest, buy plots. Each change is one atomic update. */
export function plotsOf(p: Pick<Profile, 'garden'>, now = Date.now()): Plot[] {
  const slots = (p.garden?.slots ?? []) as unknown as ({ crop?: string | null; readyAt?: Date | null; watered?: boolean } | null)[];
  return Array.from({ length: p.garden?.plots ?? gardenRules.startPlots }, (_, i) => plotOf(slots[i], i, now));
}

function checkLevel(p: Profile): void {
  if (unlockLevel(p) < gardenRules.level) throw new UserError(`The garden opens at account level ${gardenRules.level}.`);
}

type SlotDoc = { crop: string | null; plantedAt: Date | null; readyAt: Date | null; watered: boolean; ping: boolean; reminded: boolean };
const EMPTY: SlotDoc = { crop: null, plantedAt: null, readyAt: null, watered: false, ping: false, reminded: false };

/** The slots as a full array (one per plot), to change and save whole. */
function slotsOf(p: Pick<Profile, 'garden'>): SlotDoc[] {
  const raw = (p.garden?.slots ?? []) as unknown as (Partial<SlotDoc> | null)[];
  return Array.from({ length: p.garden?.plots ?? gardenRules.startPlots }, (_, i) => ({ ...EMPTY, ...(raw[i] ?? {}) }));
}

/** Saves the whole garden in one update, only if nobody changed it since `p` was read. */
function gardenChange(p: Pick<Profile, 'garden'>, slots: SlotDoc[], plots?: number) {
  const v = p.garden?.v ?? 0;
  return {
    set: { 'garden.slots': slots, 'garden.v': v + 1, ...(plots ? { 'garden.plots': plots } : {}) },
    where: { 'garden.v': v === 0 ? { $in: [null, 0] } : v },
  };
}

const conflict = (err: unknown): never => {
  if (err instanceof EconomyError) throw new UserError(err.code === 'CONFLICT' ? 'Your garden changed. Try again.' : "You can't afford that.");
  throw err;
};

/** Plants a crop in the first empty plot (or plot `index`): uses a seed you own, or buys one. */
export async function plant(userId: string, cropId: string, index?: number, guildId?: string | null): Promise<{ plot: number; bought: boolean }> {
  const crop = getCrop(cropId) ?? cropOfSeed(cropId);
  if (!crop) throw new UserError("I don't know that seed.");
  const p = await getProfile(userId);
  checkLevel(p);
  const plots = plotsOf(p);
  const target = index ?? plots.find((x) => x.state === 'empty')?.index;
  if (target === undefined || !plots[target] || plots[target]!.state !== 'empty') throw new UserError('No empty plot. Harvest one first, or buy another plot.');
  const owned = ((p.inventory ?? {}) as Record<string, number>)[seedId(crop)] ?? 0;
  const now = new Date();
  const slots = slotsOf(p);
  slots[target] = { crop: crop.id, plantedAt: now, readyAt: readyAtFor(crop, now.getTime()), watered: false, ping: false, reminded: false };
  try {
    await apply(userId, {
      ...(owned > 0 ? { items: { [seedId(crop)]: -1 } } : { wallet: -crop.seedPrice }),
      ...gardenChange(p, slots),
    }, { source: 'garden.plant', meta: { crop: crop.id } });
  } catch (err) {
    conflict(err);
  }
  noteUse('garden.plant', { userId, guildId });
  return { plot: target, bought: owned <= 0 };
}

/** Waters every growing crop that hasn't been watered: each one's time left drops by 20%. */
export async function waterAll(userId: string, guildId?: string | null): Promise<number> {
  const p = await getProfile(userId);
  const now = Date.now();
  const dry = plotsOf(p, now).filter((x) => x.state === 'growing' && !x.watered);
  if (!dry.length) throw new UserError('Nothing to water right now.');
  const slots = slotsOf(p);
  for (const x of dry) slots[x.index] = { ...slots[x.index]!, readyAt: wateredReadyAt(x.readyAt!, now), watered: true };
  try {
    await apply(userId, gardenChange(p, slots), { source: 'garden.water' });
  } catch (err) {
    conflict(err);
  }
  noteUse('garden.water', { userId, guildId });
  return dry.length;
}

export interface HarvestResult { plots: number; items: Record<string, number>; coins: number; shinies: string[]; bugs: string[]; wilted: number }

/** Harvests every ready or wilted plot at once. */
export async function harvestAll(userId: string, guildId?: string | null): Promise<HarvestResult> {
  const p = await getProfile(userId);
  const ripe = plotsOf(p).filter((x) => x.state === 'ready' || x.state === 'wilted');
  if (!ripe.length) throw new UserError('Nothing is ready yet.');
  const out: HarvestResult = { plots: ripe.length, items: {}, coins: 0, shinies: [], bugs: [], wilted: 0 };
  const found: string[] = [];
  for (const x of ripe) {
    const h = rollHarvest(x.crop!, x.state === 'wilted');
    for (const [id, q] of Object.entries(h.items)) out.items[id] = (out.items[id] ?? 0) + q;
    out.coins += h.coins;
    if (h.shiny) out.shinies.push(x.crop!.id);
    if (h.bug) out.bugs.push(h.bug);
    if (h.wilted) {
      out.wilted++;
      // A wilted crop still counts for the Harvest page
      found.push(x.crop!.id);
    }
  }
  const slots = slotsOf(p);
  for (const x of ripe) slots[x.index] = { ...EMPTY };
  try {
    await apply(userId, {
      wallet: out.coins || undefined,
      items: out.items,
      addToSet: found.length ? { 'book.found': found } : undefined,
      ...gardenChange(p, slots),
    }, { source: 'garden', meta: { plots: ripe.length } });
  } catch (err) {
    conflict(err);
  }
  for (let i = 0; i < ripe.length; i++) noteUse('garden.harvest', { userId, guildId });
  return out;
}

/** Buys the next plot (3–6). */
export async function buyPlot(userId: string, guildId?: string | null): Promise<number> {
  const p = await getProfile(userId);
  checkLevel(p);
  const have = p.garden?.plots ?? gardenRules.startPlots;
  const price = gardenRules.plotPrices[have - gardenRules.startPlots];
  if (price === undefined) throw new UserError('You have every plot.');
  try {
    await apply(userId, { wallet: -price, ...gardenChange(p, [...slotsOf(p), { ...EMPTY }], have + 1) }, { source: 'garden.plot', meta: { plot: have + 1 } });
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

/** "Ping me when ready": a ping for every growing crop that hasn't one (or cancels them all). */
export async function setGardenPing(userId: string, on: boolean, guildId?: string | null): Promise<number> {
  const p = await getProfile(userId);
  const slots = slotsOf(p);
  const now = Date.now();
  let n = 0;
  slots.forEach((x, i) => {
    const state = plotOf(x, i, now).state;
    if (on && state === 'growing' && !x.ping) { slots[i] = { ...x, ping: true, reminded: false }; n++; }
    if (!on && x.ping) { slots[i] = { ...x, ping: false }; n++; }
  });
  if (!n) throw new UserError(on ? 'Nothing growing to ping you about.' : 'No pings to cancel.');
  try {
    await apply(userId, gardenChange(p, slots), { source: 'garden.ping' });
  } catch (err) {
    conflict(err);
  }
  if (on) noteUse('remind.ping.garden', { userId, guildId });
  return n;
}
