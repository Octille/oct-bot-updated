import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/logger', () => ({ logError: vi.fn(), logInfo: vi.fn(), logNotice: vi.fn() }));

import { useTestDatabase } from './helpers/db';
import * as eco from '../src/services/economy';
import { User } from '../src/models/User';
import { crops, gardenRules, getCrop, seedId } from '../src/content/garden';
import { bugs } from '../src/content/bugs';
import { getItem } from '../src/content/items';
import { livePages } from '../src/content/collection';
import { plotOf, rollHarvest, wateredReadyAt } from '../src/game/garden';
import { buyPlot, harvestAll, plant, plotsOf, waterAll } from '../src/services/garden';
import { collectExpedition, expectedExpeditionCoins, rollExpedition, startExpedition } from '../src/services/expeditions';
import { petPerk } from '../src/services/pets';
import { claimDueTimerReminders, reminderBlock } from '../src/services/reminders';
import { render } from '../src/ui/screens';
import type { Profile } from '../src/services/economy';

const H = 3_600_000;
const ID = (n: number) => `8000000000000000${String(n).padStart(2, '0')}`;
const at = (x: number) => ({ next: () => x });

describe('garden rules', () => {
  it('16 crops (the Harvest page), every grow time pays about the same per hour; 24 bugs (the Bugs page)', () => {
    expect(crops).toHaveLength(16);
    for (const c of crops) {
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
    expect(expectedExpeditionCoins(10, 1, 'safe')).toBe(150);
    const pet = { pet: { species: 'cat', level: 10, happiness: 100, caredAt: new Date() } };
    expect(petPerk(pet as never, 'cat')).toBeGreaterThan(0);
    expect(petPerk({ ...pet, expedition: { endsAt: new Date(Date.now() + H) } } as never, 'cat')).toBe(0);
  });

  it('reminders: 3 a day, 2 h apart, quiet 23:00–08:00 local, need a time zone, pause after 14 days away', () => {
    const noon = new Date('2026-12-06T12:00:00Z');
    const base = { settings: { tzOffset: 0 }, lastActiveAt: noon };
    expect(reminderBlock(base, noon)).toBeNull();
    expect(reminderBlock({ ...base, settings: { tzOffset: null } }, noon)).toBe('no time zone');
    expect(reminderBlock({ ...base, settings: { tzOffset: 660 } }, noon)).toBe('quiet');
    expect(reminderBlock({ ...base, reminders: { sentDay: Math.floor(noon.getTime() / 86_400_000), sentCount: 3 } }, noon)).toBe('cap');
    expect(reminderBlock({ ...base, reminders: { lastAt: new Date(noon.getTime() - H) } }, noon)).toBe('gap');
    expect(reminderBlock({ ...base, lastActiveAt: new Date(noon.getTime() - 15 * 86_400_000) }, noon)).toBe('inactive');
  });

  it('the garden and remind screens render within Discord limits', () => {
    const p = { _id: '1', wallet: 50_000, bank: 0, account: { xp: 0, level: 10, prestige: 0 }, inventory: { seed_carrot: 2 }, garden: { plots: 2, slots: [] }, settings: {} } as unknown as Profile;
    const ctx = { owner: '1', origin: 'c' as const, profile: p, userName: 'Oct' };
    for (const path of ['garden', 'remind']) {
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
    expect(a).toEqual({ plot: 0, bought: false });
    const b = await plant(ID(1), 'crop_pumpkin');
    expect(b).toEqual({ plot: 1, bought: true });
    await expect(plant(ID(1), 'crop_carrot')).rejects.toThrow(/No empty plot/);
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
    expect(loot.coins).toBe(15 * 5 * 4);
    expect((await eco.getProfile(ID(2))).wallet).toBe(1_000 + loot.coins);
    await expect(collectExpedition(ID(2))).rejects.toThrow(/No expedition/);
  });

  it('a garden reminder goes out once per newly ready crop, only to players who turned it on', async () => {
    await eco.loadProfile(ID(3));
    await eco.loadProfile(ID(4));
    const ready = { crop: 'crop_carrot', plantedAt: new Date(), readyAt: new Date(Date.now() - 60_000), watered: false, reminded: false };
    const noon = new Date(); noon.setUTCHours(12, 0, 0, 0);
    await User.updateOne({ _id: ID(3) }, { $set: { 'settings.remindGarden': true, 'settings.tzOffset': 0, 'garden.slots': [ready], lastActiveAt: noon } });
    await User.updateOne({ _id: ID(4) }, { $set: { 'garden.slots': [ready] } });
    const due = await claimDueTimerReminders(noon);
    expect(due.map((d) => d.userId)).toEqual([ID(3)]);
    expect(await claimDueTimerReminders(new Date(noon.getTime() + 3 * H))).toEqual([]);
  });
});
