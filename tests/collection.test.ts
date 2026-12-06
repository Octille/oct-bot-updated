import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/logger', () => ({ logError: vi.fn(), logInfo: vi.fn(), logNotice: vi.fn() }));

import { useTestDatabase } from './helpers/db';
import * as eco from '../src/services/economy';
import { User } from '../src/models/User';
import { Transaction } from '../src/models/Transaction';
import { BOOK_ITEMS, bookPages, bookSets, livePages, shinyId } from '../src/content/collection';
import { getItem, items } from '../src/content/items';
import { getCosmetic } from '../src/content/cosmetics';
import { bookLuck, pendingRewards, rollShiny, stepReached } from '../src/game/collection';
import { claimBookRewards } from '../src/services/collection';
import { computeBookBackfill } from '../src/services/bookBackfill';
import { isRareItem } from '../src/services/items';
import { luckBonus } from '../src/services/progression';
import { bookPageCard } from '../src/lib/cards';

const ID = (n: number) => `5000000000000000${String(n).padStart(2, '0')}`;

describe('collection book content', () => {
  it('pages, sets and shinies fit together', () => {
    expect(livePages().map((p) => p.id)).toEqual(['fish', 'wildlife', 'gems', 'treasures', 'bugs', 'fossils', 'harvest']);
    expect(BOOK_ITEMS).toHaveLength(186);
    expect(new Set(BOOK_ITEMS).size).toBe(186);
    for (const id of BOOK_ITEMS) expect(getItem(id), id).toBeTruthy();
    for (const s of bookSets) {
      const page = bookPages.find((p) => p.id === s.page)!;
      for (const id of s.items) expect(page.items, `${s.id}: ${id}`).toContain(id);
      expect(getCosmetic(s.title)?.kind).toBe('title');
      expect(s.coins).toBeGreaterThanOrEqual(10_000);
      expect(s.coins).toBeLessThanOrEqual(250_000);
    }
    // Shinies: one per book item, 5× the price, always treated as rare by bulk sales
    expect(items.filter((i) => i.id.endsWith('_s'))).toHaveLength(186);
    expect(getItem(shinyId('fish_sardine'))!.sellPrice).toBe(getItem('fish_sardine')!.sellPrice * 5);
    expect(isRareItem(shinyId('fish_sardine'))).toBe(true);
    // Steps: found ≥ ceil(percent × size), like the fishdex
    expect(stepReached(3, 13, 25)).toBe(false);
    expect(stepReached(4, 13, 25)).toBe(true);
    // Area sets: one per area beyond the first, ₪25k–250k by tier
    expect(bookSets).toHaveLength(35);
    expect(bookSets.filter((s) => s.coins === 250_000).map((s) => s.id).sort()).toEqual(['abyss', 'badlands', 'legends', 'sunken', 'void']);
  });

  it('shinies are 1 in 256 (1 in 200 with a Luck Potion), only for book items', () => {
    const at = (x: number) => ({ next: () => x });
    expect(rollShiny('fish_salmon', {}, at(0.001))).toBe('fish_salmon_s');
    expect(rollShiny('fish_salmon', {}, at(0.0045))).toBe('fish_salmon');
    expect(rollShiny('fish_salmon', { boosts: { luck: new Date(Date.now() + 60_000) } }, at(0.0045))).toBe('fish_salmon_s');
    expect(rollShiny('crate_common', {}, at(0))).toBe('crate_common');
  });

  it('a completed page gives +1 luck in its activity only', () => {
    const fish = bookPages.find((p) => p.id === 'fish')!;
    const p = { book: { found: [...fish.items] } };
    expect(bookLuck(p, 'fish')).toBe(1);
    expect(bookLuck(p, 'hunt')).toBe(0);
    expect(luckBonus(p as never, 'fish')).toBe(1);
    expect(luckBonus(p as never)).toBe(0);
  });

  it('renders a page image under 250 KB', async () => {
    const page = bookPages[0]!;
    const t = Date.now();
    const png = await bookPageCard({ title: 'Fish', items: page.items, found: new Set(page.items.slice(0, 9)), shiny: new Set([page.items[0]!]), foundCount: 9, total: 16, shinyCount: 1, accent: '#7f83be' });
    expect(png.length).toBeLessThan(250_000);
    expect(Date.now() - t).toBeLessThan(3_000);
  });
});

describe('collection book (database)', () => {
  useTestDatabase();

  it('your own finds count; gifts, trades and transfers do not; a shiny counts as the item too', async () => {
    await eco.loadProfile(ID(1));
    await eco.apply(ID(1), { items: { fish_salmon: 1 } }, { source: 'fish' });
    await eco.apply(ID(1), { items: { hunt_deer: 1 } }, { source: 'gift', transfer: true });
    await eco.apply(ID(1), { items: { gem_ruby: 1 } }, { source: 'trade', transfer: true });
    await eco.apply(ID(1), { items: { dig_vase: 1 } }, { source: 'eco.give' });
    await eco.apply(ID(1), { items: { [shinyId('crime_ring')]: 1 } }, { source: 'crime' });
    await eco.apply(ID(1), { items: { crate_common: 1 } }, { source: 'daily' });
    const u = (await User.findById(ID(1)).lean())!;
    expect([...u.book!.found!].sort()).toEqual(['crime_ring', 'fish_salmon']);
    expect(u.book!.shiny).toEqual(['crime_ring']);
  });

  it('pays a completed set and reached steps once, with the title', async () => {
    await eco.loadProfile(ID(2));
    const small = bookSets.find((s) => s.id === 'smallgame')!;
    await eco.apply(ID(2), { items: Object.fromEntries(small.items.map((id) => [id, 1])) }, { source: 'hunt' });
    const before = (await eco.getProfile(ID(2))).wallet;
    const due = pendingRewards(await eco.getProfile(ID(2)));
    // Small Game (₪15k); Wildlife 25% needs 8 of 29 now
    expect(due.sets.map((s) => s.id)).toEqual(['smallgame']);
    expect(due.steps).toEqual([]);
    const lines = await claimBookRewards(ID(2));
    expect(lines.join('\n')).toMatch(/Small Game/);
    const after = await eco.getProfile(ID(2));
    expect(after.wallet - before).toBe(15_000);
    expect(after.cosmetics?.owned).toContain('title_small_game');
    // Never twice
    expect(await claimBookRewards(ID(2))).toEqual([]);
    expect((await eco.getProfile(ID(2))).wallet).toBe(after.wallet);
  });

  it('fish page steps are the fishdex rewards: already claimed ones never pay again', async () => {
    await eco.loadProfile(ID(3));
    await User.updateOne({ _id: ID(3) }, { $set: { fishdexRewards: [25] } });
    const fish = bookPages.find((p) => p.id === 'fish')!;
    // 18 of 36 = 50%
    await eco.apply(ID(3), { items: Object.fromEntries(fish.items.slice(0, 18).map((id) => [id, 1])) }, { source: 'fish' });
    const due = pendingRewards(await eco.getProfile(ID(3)));
    expect(due.fishSteps.map((s) => s.percent)).toEqual([50]);
  });

  it('the backfill marks fishdex, inventory and logged finds, not gifts, and pays nothing itself', async () => {
    await eco.loadProfile(ID(4));
    await User.updateOne({ _id: ID(4) }, { $set: { 'fishdex.fish_carp': { caught: 2, biggest: 1 }, 'inventory.gem_quartz': 3 } });
    await Transaction.create([
      { userId: ID(4), kind: 'item', itemId: 'dig_bottle', delta: 1, source: 'dig' },
      { userId: ID(4), kind: 'item', itemId: 'hunt_fox', delta: 1, source: 'gift', transfer: true },
    ]);
    const { report, writes } = await computeBookBackfill();
    const w = writes.find((x) => x._id === ID(4))!;
    expect(w.found.sort()).toEqual(['dig_bottle', 'fish_carp', 'gem_quartz']);
    expect(report.totalCoins).toBe(0);
  });
});
