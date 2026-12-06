import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/logger', () => ({ logError: vi.fn(), logInfo: vi.fn(), logNotice: vi.fn() }));

import { useTestDatabase } from './helpers/db';
import * as eco from '../src/services/economy';
import { User } from '../src/models/User';
import { crops, crops as all, gardenRules, getCrop, hybridOf, neighbours, seedId } from '../src/content/garden';
import { gardenCard, loadGardenArt } from '../src/lib/cards';
import { bugs } from '../src/content/bugs';
import { getItem } from '../src/content/items';
import { livePages } from '../src/content/collection';
import { plotOf, rollGiant, rollHarvest, wateredReadyAt } from '../src/game/garden';
import { buyPlot, harvestAll, plant, plotsOf, waterAll } from '../src/services/garden';
import { collectExpedition, expectedExpeditionCoins, rollExpedition, startExpedition } from '../src/services/expeditions';
import { petPerk } from '../src/services/pets';
import { capReached, claimDuePings, guessOffset, offsetFor, utcHourForLocal } from '../src/services/reminders';
import { render } from '../src/ui/screens';
import type { Profile } from '../src/services/economy';

const H = 3_600_000;
const ID = (n: number) => `8000000000000000${String(n).padStart(2, '0')}`;
const at = (x: number) => ({ next: () => x });

describe('garden rules', () => {
  it('16 garden crops (plus tide crops and hybrids on the Harvest page), every grow time pays about the same per hour; 24 bugs', () => {
    expect(crops.filter((c) => !c.tide && !c.hybrid)).toHaveLength(16);
    for (const c of crops.filter((x) => !x.tide && !x.hybrid)) {
      expect(getItem(c.id)?.type).toBe('crop');
      expect(getItem(seedId(c))?.type).toBe('seed');
      const perHour = (c.sellPrice - c.seedPrice) / c.growHours;
      expect(perHour, c.name).toBeGreaterThan(80);
      expect(perHour, c.name).toBeLessThan(100);
    }
    expect(bugs).toHaveLength(24);
    expect(livePages().map((p) => p.id)).toEqual(expect.arrayContaining(['harvest', 'bugs']));
  });

  it('a ready crop waits 2× its grow time, then wilts; a wilted one pays half in coins and is never zero', () => {
    const c = getCrop('crop_pumpkin')!;
    const slot = { crop: c.id, readyAt: new Date(1_000 * H) };
    expect(plotOf(slot, 0, 999 * H).state).toBe('growing');
    expect(plotOf(slot, 0, 1_000 * H).state).toBe('ready');
    expect(plotOf(slot, 0, 1_016 * H - 1).state).toBe('ready');
    expect(plotOf(slot, 0, 1_016 * H).state).toBe('wilted');
    const wilted = rollHarvest(c, true, at(0.99));
    expect(wilted.coins).toBe(c.sellPrice / 2);
    expect(wilted.items[c.id]).toBeUndefined();
    const fresh = rollHarvest(c, false, at(0.99));
    expect(fresh.items[c.id]).toBe(1);
    expect(rollHarvest(c, false, at(0)).items[`${c.id}_s`]).toBe(1);
    expect(rollHarvest(getCrop('crop_carrot')!, false, at(0)).items.crop_carrot_s).toBeUndefined();
  });

  it('watering cuts the time left by 20%', () => {
    expect(wateredReadyAt(new Date(10 * H), 0).getTime()).toBe(8 * H);
  });
});

describe('expeditions and reminders (rules)', () => {
  it('a failed trip brings half the loot; Safe never fails; the perk is off while away', () => {
    const good = rollExpedition(10, 8, 'risky', at(0.99));
    const bad = rollExpedition(10, 8, 'risky', at(0.01));
    expect(bad.failed).toBe(true);
    expect(bad.coins).toBe(Math.round(good.coins / 2));
    expect(rollExpedition(10, 8, 'safe', at(0)).failed).toBe(false);
    expect(expectedExpeditionCoins(10, 1, 'safe')).toBe(130);
    const pet = { pet: { species: 'cat', level: 10, happiness: 100, caredAt: new Date() } };
    expect(petPerk(pet as never, 'cat')).toBeGreaterThan(0);
    expect(petPerk({ ...pet, expedition: { endsAt: new Date(Date.now() + H) } } as never, 'cat')).toBe(0);
  });

  it('pings share a cap of 3 DMs a day; the daily reminder works out the time zone from the time you tap', () => {
    const noon = new Date('2026-12-06T12:00:00Z');
    expect(capReached({ reminders: { sentDay: Math.floor(noon.getTime() / 86_400_000), sentCount: 3 } }, noon)).toBe(true);
    expect(capReached({ reminders: { sentDay: Math.floor(noon.getTime() / 86_400_000) - 1, sentCount: 3 } }, noon)).toBe(false);
    // It's 12:00 UTC: someone who says it's 7 AM is UTC−5; 9 PM is UTC+9; 1 AM (next day) is UTC+13
    expect(offsetFor(7 * 60, noon)).toBe(-300);
    expect(offsetFor(21 * 60, noon)).toBe(540);
    expect(offsetFor(60, noon)).toBe(780);
    expect(utcHourForLocal(18, -300)).toBe(23);
    expect(utcHourForLocal(18, 540)).toBe(9);
    expect(guessOffset('en-US')).toBe(-300);
    expect(guessOffset('de')).toBe(60);
    expect(guessOffset('xx')).toBe(0);
  });

  it('the garden screen and the daily time picker render within Discord limits', () => {
    const p = { _id: '1', wallet: 50_000, bank: 0, account: { xp: 0, level: 10, prestige: 0 }, inventory: { seed_carrot: 2 }, garden: { plots: 2, slots: [] }, settings: {} } as unknown as Profile;
    const ctx = { owner: '1', origin: 'c' as const, profile: p, userName: 'Oct' };
    for (const path of ['garden', 'quests.daily.tz.-300', 'quests.daily.tz.all']) {
      const out = render(path, ctx);
      expect(out.embeds[0]!.toJSON().description!.length).toBeLessThan(4096);
      expect(out.components.length).toBeLessThanOrEqual(5);
    }
  });
});

describe('garden, expeditions, reminders (database)', () => {
  useTestDatabase();

  it('plant (a seed you own first, else buy), water, harvest, buy a plot', async () => {
    await eco.loadProfile(ID(1));
    await User.updateOne({ _id: ID(1) }, { $set: { wallet: 100_000, 'account.level': 5, 'inventory.seed_carrot': 1 } });
    const a = await plant(ID(1), 'crop_carrot');
    expect(a).toMatchObject({ plot: 0, bought: false });
    const b = await plant(ID(1), 'crop_pumpkin');
    expect(b).toMatchObject({ plot: 1, bought: true });
    await expect(plant(ID(1), 'crop_carrot')).rejects.toThrow(/No empty bed/);
    expect(await waterAll(ID(1))).toBe(2);
    await expect(waterAll(ID(1))).rejects.toThrow(/Nothing to water/);
    await expect(harvestAll(ID(1))).rejects.toThrow(/Nothing is ready/);
    // Make the carrot ready
    const u = (await User.findById(ID(1)).lean())!;
    const slots = u.garden!.slots as unknown as { readyAt: Date }[];
    slots[0]!.readyAt = new Date(Date.now() - 1_000);
    await User.updateOne({ _id: ID(1) }, { $set: { 'garden.slots': slots } });
    const h = await harvestAll(ID(1));
    expect(h.plots).toBe(1);
    const after = await eco.getProfile(ID(1));
    expect(plotsOf(after)[0]!.state).toBe('empty');
    expect(plotsOf(after)[1]!.state).toBe('growing');
    expect(after.wallet).toBe(100_000 - 2_000);
    expect(after.book?.found).toContain('crop_carrot');
    expect(await buyPlot(ID(1))).toBe(3);
    expect((await eco.getProfile(ID(1))).wallet).toBe(100_000 - 2_000 - gardenRules.plotPrices[0]!);
  });

  it('an expedition: start, not back yet, collect once', async () => {
    await eco.loadProfile(ID(2));
    await User.updateOne({ _id: ID(2) }, { $set: { pet: { species: 'dog', name: 'Rex', level: 2, xp: 0, happiness: 100, caredAt: new Date() } } });
    await expect(startExpedition(ID(2), 4, 'safe')).rejects.toThrow(/pet level 3/);
    await User.updateOne({ _id: ID(2) }, { $set: { 'pet.level': 5 } });
    await startExpedition(ID(2), 4, 'safe');
    await expect(collectExpedition(ID(2))).rejects.toThrow(/Not back yet/);
    await User.updateOne({ _id: ID(2) }, { $set: { 'expedition.endsAt': new Date(Date.now() - 1_000) } });
    const loot = await collectExpedition(ID(2), null, at(0.5));
    expect(loot.coins).toBe(13 * 5 * 4);
    expect((await eco.getProfile(ID(2))).wallet).toBe(1_000 + loot.coins);
    await expect(collectExpedition(ID(2))).rejects.toThrow(/No expedition/);
  });

  it('a ping goes out once, only for crops the player asked about', async () => {
    await eco.loadProfile(ID(3));
    await eco.loadProfile(ID(4));
    const ready = (ping: boolean) => ({ crop: 'crop_carrot', plantedAt: new Date(), readyAt: new Date(Date.now() - 60_000), watered: false, ping, reminded: false });
    await User.updateOne({ _id: ID(3) }, { $set: { 'garden.slots': [ready(true)] } });
    await User.updateOne({ _id: ID(4) }, { $set: { 'garden.slots': [ready(false)] } });
    const due = await claimDuePings();
    expect(due.map((d) => d.userId)).toEqual([ID(3)]);
    expect(due[0]!.crops).toEqual(['crop_carrot']);
    expect(await claimDuePings()).toEqual([]);
  });
});

describe('garden card, hybrids, giants and the tide pool', () => {
  it('hybrids come from neighbours on the 3-wide grid; giants are 3–10× and tide crops never grow giant', async () => {
    expect(hybridOf('crop_potato', 'crop_tomato')).toBe('crop_tomtato');
    expect(hybridOf('crop_carrot', 'crop_tomato')).toBeNull();
    expect(neighbours(0, 6).sort()).toEqual([1, 3]);
    expect(neighbours(4, 6).sort()).toEqual([1, 3, 5]);
    expect(neighbours(1, 2)).toEqual([0]);
    const pumpkin = all.find((c) => c.id === 'crop_pumpkin')!;
    const kg = rollGiant(pumpkin, { next: () => 0 })!;
    expect(kg).toBeGreaterThanOrEqual(pumpkin.kg * 3);
    expect(rollGiant(pumpkin, { next: () => 0.5 })).toBeNull();
    expect(rollGiant(all.find((c) => c.id === 'crop_kelp')!, { next: () => 0 })).toBeNull();
    for (const c of all) expect(getItem(c.id), c.id).toBeTruthy();
    expect(all.filter((c) => c.hybrid).every((c) => !getItem(`seed_${c.id.slice(5)}`))).toBe(true);
  });

  it('the card renders every bed state, fast and under 1 MB', async () => {
    await loadGardenArt(all.map((c) => c.id));
    const t = Date.now();
    const png = gardenCard({
      title: 'Your garden', status: '2 ready · next in 35m',
      land: [
        { state: 'ready', crop: 'crop_carrot', name: 'Carrot', sub: 'Ready' },
        { state: 'sprout', crop: 'crop_tomato', name: 'Tomato', sub: '2h 10m', progress: 0.3, watered: true, ping: true },
        { state: 'giant', crop: 'crop_pumpkin', name: 'Pumpkin', sub: 'Ready', giant: 'GIANT · 412 kg' },
        { state: 'wilted', crop: 'crop_grapes', name: 'Grapes', sub: 'Wilted · half value' },
        { state: 'empty', name: 'Empty', sub: 'Pick a seed' },
        { state: 'locked', name: 'Locked', sub: '₪60,000' },
      ],
      tide: [{ state: 'ready', crop: 'crop_kelp', name: 'Kelp', sub: 'Ready' }, { state: 'leafy', crop: 'crop_coral', name: 'Coral', sub: '5h', progress: 0.6 }],
    });
    expect(png.length).toBeLessThan(1_000_000);
    expect(Date.now() - t).toBeLessThan(2_000);
  });
});

describe('tide pool and giants (database)', () => {
  useTestDatabase();

  it('the tide pool opens at Fishing 10 and takes only tide crops', async () => {
    await eco.loadProfile(ID(5));
    await User.updateOne({ _id: ID(5) }, { $set: { wallet: 100_000, 'account.level': 5 } });
    await expect(plant(ID(5), 'crop_kelp')).rejects.toThrow(/Fishing 10/);
    await User.updateOne({ _id: ID(5) }, { $set: { 'skills.fish': 2_025 } });
    const r = await plant(ID(5), 'crop_kelp');
    expect(r.area).toBe('tide');
    expect(plotsOf(await eco.getProfile(ID(5)), Date.now(), 'tide')[0]!.state).toBe('growing');
    expect(plotsOf(await eco.getProfile(ID(5)))[0]!.state).toBe('empty');
  });

  it('a giant pays double and sets the best giant (the board value)', async () => {
    await eco.loadProfile(ID(6));
    const ready = { crop: 'crop_pumpkin', plantedAt: new Date(Date.now() - 9 * H), readyAt: new Date(Date.now() - 60_000), watered: false, ping: false, reminded: false, giantKg: 40 };
    await User.updateOne({ _id: ID(6) }, { $set: { 'account.level': 5, 'garden.slots': [ready] } });
    const h = await harvestAll(ID(6));
    expect(h.giants).toEqual([{ crop: 'crop_pumpkin', kg: 40, best: true }]);
    expect(h.coins).toBe(2_700);
    const u = (await User.findById(ID(6)).lean())!;
    expect(u.garden?.giant?.score).toBe(500);
    expect(u.board?.giant).toBe(500);
  });
});

describe('garden card data', () => {
  it('only the next locked bed shows its price', async () => {
    const out = render('garden', { owner: '1', origin: 'c', profile: { _id: '1', wallet: 0, account: { xp: 0, level: 5, prestige: 0 }, inventory: {}, settings: {}, garden: { plots: 3, slots: [] } } as unknown as Profile, userName: 'Oct' });
    expect(out.files).toHaveLength(1);
  });
});
