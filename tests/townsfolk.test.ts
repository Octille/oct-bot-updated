import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/logger', () => ({ logError: vi.fn(), logInfo: vi.fn(), logNotice: vi.fn() }));

import { useTestDatabase } from './helpers/db';
import * as eco from '../src/services/economy';
import { User } from '../src/models/User';
import { CHAIN_DONE, CHAIN_LENGTH, npcs, voiceLines, getNpc } from '../src/content/townsfolk';
import { STARTER_DONE, STARTER_STEPS } from '../src/content/starter';
import { areas } from '../src/content/skills';
import { getCosmetic } from '../src/content/cosmetics';
import { getRecipe, recipes } from '../src/content/crafting';
import { BOOK_ITEMS } from '../src/content/collection';
import { getItem } from '../src/content/items';
import { isHybrid } from '../src/content/garden';
import { lore } from '../src/content/lore';
import { chainOf, claimStep, counterOf, meet, noteMapOpened, voiceNote } from '../src/services/townsfolk';
import { addWish, MAX_WISH, whereFound, wishHere, wishHits, wishlistLines, wishlistOf } from '../src/services/wishlist';
import { findLine } from '../src/services/collection';
import { getRotation } from '../src/services/shop';
import { commands } from '../src/commands';
import { craftBlock } from '../src/services/crafting';
import { journalGoals } from '../src/ui/journal';
import { render } from '../src/ui/screens';
import type { Profile } from '../src/services/economy';

const ID = (n: number) => `8100000000000000${String(n).padStart(2, '0')}`;

describe('townsfolk content', () => {
  it('five townsfolk, five steps each, every step with dialogue; Oct follows getting started', () => {
    expect(npcs.map((n) => n.id)).toEqual(['oct', 'marlo', 'grit', 'wren', 'sable']);
    for (const n of npcs) {
      expect(n.steps, n.name).toHaveLength(CHAIN_LENGTH);
      for (const s of n.steps) {
        expect(s.start.length, `${n.name}: ${s.task}`).toBeGreaterThan(10);
        expect(s.done.length, `${n.name}: ${s.task}`).toBeGreaterThan(5);
        expect(s.target).toBeGreaterThan(0);
      }
      expect(getCosmetic(n.title)?.kind, n.title).toBe('title');
      if (n.recipe) expect(getRecipe(n.recipe)?.learnedFrom, n.recipe).toBe(n.id);
    }
    // Oct's first four steps are getting started, in the same order
    expect(npcs[0]!.steps.slice(0, 4).map((s) => s.task)).toEqual(['Do a shift with /work', 'Catch a fish', 'Claim /daily', 'Buy something in /shop']);
    expect(STARTER_STEPS.map((s) => s.command)).toEqual(['work', 'fish', 'daily', 'shop']);
  });

  it('no coins: step rewards are XP only, and the learned recipes are craft-only coin sinks', () => {
    for (const n of npcs) for (const s of n.steps) expect(Object.keys(s)).not.toContain('coins');
    for (const r of recipes.filter((x) => x.learnedFrom)) {
      expect(r.coins).toBeGreaterThanOrEqual(50_000);
      expect(getCosmetic(r.output)?.exclusive).toBe('crafted');
    }
  });

  it('a voice line for every area (three each) and for crime', () => {
    for (const [skill, list] of Object.entries(areas)) {
      for (const a of list) expect(voiceLines[`${skill}_${a.tier}`], `${skill} ${a.name}`).toHaveLength(3);
    }
    expect(voiceLines.crime).toHaveLength(3);
  });

  it('lore for every rare-or-better book item, and none for items not in the book', () => {
    const rare = new Set(['rare', 'epic', 'legendary', 'mythic']);
    const want = BOOK_ITEMS.filter((id) => rare.has(getItem(id)?.rarity ?? ''));
    for (const id of want) expect(lore[id], id).toBeTruthy();
    for (const id of Object.keys(lore)) expect(BOOK_ITEMS, id).toContain(id);
    expect(want.length).toBe(128);
  });

  it('wishlist items know where they turn up; area-1 finds turn up in every area', () => {
    expect(whereFound('fish_eel')).toEqual({ skill: 'fish', tier: 2 });
    expect(whereFound('fish_salmon')).toEqual({ skill: 'fish', tier: 1 });
    const p = { book: { found: [], wish: ['fish_salmon', 'fish_eel'] } } as unknown as Profile;
    expect(wishHere(p, 'fish', 3)).toEqual(['fish_salmon']);
    expect(wishHere(p, 'fish', 2)).toEqual(['fish_salmon', 'fish_eel']);
  });
});

describe('placeholders and the wishlist', () => {
  it('/adventure is hidden from Discord and /help (Phase 3\'s name), but buttons can still open it; /map is a command again', () => {
    expect(commands.filter((c) => c.hidden).map((c) => c.data.name).sort()).toEqual(['adventure']);
    const help = render('help.economy', { owner: ID(9), origin: 'c', profile: { _id: ID(9), wallet: 0, bank: 0 } as unknown as Profile, userName: 'Oct' });
    const text = JSON.stringify(help.embeds.map((e) => e.toJSON()));
    expect(text).not.toMatch(/\/adventure\b/);
  });

  it('a wishlist item says so on the find itself; the journal section shows where, and the merchant', () => {
    const before = { _id: ID(9), book: { found: [], wish: ['gem_octite', 'fish_eel'] } } as unknown as Profile;
    expect(findLine(before, 'gem_octite', ID(9))).toMatch(/On your wishlist!/);
    expect(findLine(before, 'gem_ruby', ID(9)) ?? '').not.toMatch(/wishlist/);
    expect(wishHits(before, ['fish_eel', 'mat_ore_common'])).toEqual(['fish_eel']);
    // A day when the merchant stocks Octite
    let day = new Date(Date.UTC(2026, 11, 1));
    while (!getRotation(day).stock.some((x) => x.id === 'gem_octite')) day = new Date(day.getTime() + 86_400_000);
    const lines = wishlistLines(before, day);
    expect(lines[0]).toMatch(/\*\*Octite\*\* · \*\*in the shop today\*\*/);
    expect(lines[1]).toMatch(/River \(Fishing\) · locked: /);
  });
});

describe('townsfolk chains (database)', () => {
  useTestDatabase();

  it('progress counts from meeting; a step pays XP (never coins) once, then the next one starts', async () => {
    await eco.loadProfile(ID(1));
    await User.updateOne({ _id: ID(1) }, { $set: { wallet: 5_000, 'stats.fishCaught': 40 } });
    let p = await eco.getProfile(ID(1));
    expect(chainOf(p, 'marlo').step).toBe(0);
    await meet(ID(1), 'marlo');
    p = await eco.getProfile(ID(1));
    expect(chainOf(p, 'marlo')).toMatchObject({ step: 1, progress: 0, target: 5, claimable: false });
    await expect(claimStep(ID(1), 'marlo')).rejects.toThrow(/still waiting/);

    await User.updateOne({ _id: ID(1) }, { $inc: { 'stats.fishCaught': 5 } });
    p = await eco.getProfile(ID(1));
    expect(chainOf(p, 'marlo').claimable).toBe(true);
    const voice = voiceNote(p, 'fish');
    expect(voice).toMatch(/Marlo wants a word/);

    const [a, b] = await Promise.allSettled([claimStep(ID(1), 'marlo'), claimStep(ID(1), 'marlo')]);
    expect([a, b].filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    p = await eco.getProfile(ID(1));
    expect(p.wallet).toBe(5_000);
    expect((p.skills as Record<string, number>).fish).toBe(150);
    expect(p.account?.xp).toBe(50);
    expect(chainOf(p, 'marlo')).toMatchObject({ step: 2, progress: 0 });
  });

  it('the last step gives the title and teaches the recipe (craftable only after)', async () => {
    await eco.loadProfile(ID(2));
    await User.updateOne({ _id: ID(2) }, { $set: { 'town.wren.step': CHAIN_LENGTH, 'town.wren.base': 0, 'book.found': ['hunt_rabbit'] } });
    let p = await eco.getProfile(ID(2));
    expect(craftBlock(p, getRecipe('frame_feathered')!)).toMatch(/Learn it from Wren/);
    expect(chainOf(p, 'wren')).toMatchObject({ step: 5, progress: 1, target: 10, claimable: false });
    const animals = ['hunt_rabbit', 'hunt_squirrel', 'hunt_pheasant', 'hunt_duck', 'hunt_fox', 'hunt_turkey', 'hunt_deer', 'hunt_boar', 'hunt_wolf', 'hunt_bear'];
    await User.updateOne({ _id: ID(2) }, { $set: { 'book.found': animals } });
    const r = await claimStep(ID(2), 'wren');
    expect(r.title).toBe('title_trailwise');
    expect(r.recipe).toBe('frame_feathered');
    p = await eco.getProfile(ID(2));
    expect(chainOf(p, 'wren').step).toBe(CHAIN_DONE);
    expect(p.cosmetics?.owned).toContain('title_trailwise');
    expect(craftBlock(p, getRecipe('frame_feathered')!)).toBeNull();
  });

  it("Oct: getting started is the prologue; afterwards opening /map gives the Islander title", async () => {
    await eco.loadProfile(ID(3));
    await User.updateOne({ _id: ID(3) }, { $set: { 'onboarding.step': 2 } });
    let p = await eco.getProfile(ID(3));
    expect(chainOf(p, 'oct')).toMatchObject({ step: 2, claimable: false });
    await User.updateOne({ _id: ID(3) }, { $set: { 'onboarding.step': STARTER_DONE } });
    p = await eco.getProfile(ID(3));
    expect(chainOf(p, 'oct')).toMatchObject({ step: 5, claimable: false });
    await noteMapOpened(ID(3));
    p = await eco.getProfile(ID(3));
    expect(chainOf(p, 'oct').claimable).toBe(true);
    const wallet = p.wallet;
    const r = await claimStep(ID(3), 'oct');
    expect(r.title).toBe('title_islander');
    p = await eco.getProfile(ID(3));
    expect(chainOf(p, 'oct').step).toBe(CHAIN_DONE);
    expect(p.wallet).toBe(wallet);
    // Veterans (no getting started) are at Oct's last step straight away
    await eco.loadProfile(ID(4));
    await User.updateOne({ _id: ID(4) }, { $set: { migratedFromV2: true } });
    expect(chainOf(await eco.getProfile(ID(4)), 'oct').step).toBe(5);
  });

  it('the new activity stats save through apply() (area uses, fossils by area, fast and good hunts)', async () => {
    await eco.loadProfile(ID(8));
    await eco.apply(ID(8), { inc: { 'stats.areaUses.fish_2': 1, 'stats.fossilsAt.3': 1, 'stats.fastHunts': 1, 'stats.goodHunts': 2 } }, { source: 'test' });
    await eco.apply(ID(8), { inc: { 'stats.areaUses.fish_2': 1 } }, { source: 'test' });
    const p = await eco.getProfile(ID(8));
    expect(counterOf(p, 'stats.areaUses.fish_2')).toBe(2);
    expect(counterOf(p, 'stats.fossilsAt.3')).toBe(1);
    expect(counterOf(p, 'stats.fastHunts')).toBe(1);
    expect(counterOf(p, 'stats.goodHunts')).toBe(2);
  });

  it('counters: successful crimes and epic-or-better loot', async () => {
    await eco.loadProfile(ID(5));
    await User.updateOne({ _id: ID(5) }, { $set: { 'stats.crimes': 10, 'stats.crimesFailed': 4, 'stats.crimeLootItems': { crime_watch: 3, crime_ring: 1, crime_bond: 1 } } });
    const p = await eco.getProfile(ID(5));
    expect(counterOf(p, 'crimeWins')).toBe(6);
    expect(counterOf(p, 'epicLoot')).toBe(2);
  });

  it(`wishlist: up to ${MAX_WISH} missing book items, never one you've found`, async () => {
    await eco.loadProfile(ID(6));
    await User.updateOne({ _id: ID(6) }, { $set: { 'book.found': ['fish_salmon'] } });
    await expect(addWish(ID(6), 'fish_salmon')).rejects.toThrow(/already found/);
    await expect(addWish(ID(6), 'not_an_item')).rejects.toThrow(/isn't in the collection book/);
    const missing = BOOK_ITEMS.filter((id) => id.startsWith('fish_') && id !== 'fish_salmon' && !isHybrid(id)).slice(0, MAX_WISH + 1);
    for (const id of missing.slice(0, MAX_WISH)) await addWish(ID(6), id);
    await expect(addWish(ID(6), missing[MAX_WISH]!)).rejects.toThrow(/full/);
    expect(wishlistOf(await eco.getProfile(ID(6)))).toHaveLength(MAX_WISH);
  });

  it('the journal lists a townsperson with a word and the screens render', async () => {
    await eco.loadProfile(ID(7));
    await User.updateOne({ _id: ID(7) }, { $set: { 'town.grit.step': 1, 'town.grit.base': 0, 'stats.mined': 9, 'onboarding.step': STARTER_DONE } });
    const p = await eco.getProfile(ID(7));
    const goals = journalGoals({ owner: ID(7), origin: 'h', profile: p, userName: 'Oct' });
    expect(goals.map((g) => g.line)).toContain(`${getNpc('grit')!.emoji} **Old Grit wants a word**`);
    const hub = render('hub', { owner: ID(7), origin: 'h', profile: p, userName: 'Oct' }).embeds[0]!.toJSON();
    expect(hub.fields?.find((f) => f.name === 'Today')?.value).toMatch(/Old Grit wants a word/);
    const talk = render('adv.grit', { owner: ID(7), origin: 'h', profile: p, userName: 'Oct' });
    expect(talk.embeds[0]!.toJSON().description).toMatch(/Swing a pick five times/);
  });
});
