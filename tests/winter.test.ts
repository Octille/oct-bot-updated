import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/logger', () => ({ logError: vi.fn(), logInfo: vi.fn(), logNotice: vi.fn() }));

import { useTestDatabase } from './helpers/db';
import { bosses, rotationBosses } from '../src/content/events';
import { getCosmetic, shopCosmetics } from '../src/content/cosmetics';
import { getCrate } from '../src/content/crates';
import { getItem } from '../src/content/items';
import { isWinter, winterRules, winterShop } from '../src/content/winter';
import { expectedCrateValue } from '../src/game/crates';
import { Drop } from '../src/models/Events';
import { User } from '../src/models/User';
import { grabDrop } from '../src/services/drops';
import { buyWinter } from '../src/services/winter';
import { winterScreen } from '../src/ui/winter';

const DURING = new Date('2026-12-24T12:00:00Z');
const AFTER = new Date('2027-01-02T00:00:00Z');

describe('winter event 2026', () => {
  it('runs Dec 18 00:00 UTC to Jan 2 00:00 UTC, then turns itself off', () => {
    expect(isWinter(new Date('2026-12-17T23:59:59Z'))).toBe(false);
    expect(isWinter(new Date('2026-12-18T00:00:00Z'))).toBe(true);
    expect(isWinter(DURING)).toBe(true);
    expect(isWinter(AFTER)).toBe(false);
    expect(winterScreen({ userId: 'u', snowflakes: 500, owned: [] }, AFTER).components).toEqual([]); // shop closed
  });

  it('the Frost Giant is only an event boss: the weekly rotation is unchanged', () => {
    expect(rotationBosses.map((b) => b.id)).toEqual(['kraken', 'robot', 'taxman', 'crab']);
    expect(bosses.find((b) => b.id === 'frost_giant')).toBeTruthy();
  });

  it('event cosmetics are never in the coin shop; Gift Crates and snowflakes can\'t be traded or sold', () => {
    for (const e of winterShop.filter((x) => x.kind === 'cosmetic')) {
      expect(getCosmetic(e.id)?.exclusive, e.id).toBe('event');
      expect(shopCosmetics().some((c) => c.id === e.id)).toBe(false);
    }
    expect(getItem('crate_gift')).toMatchObject({ tradable: false, sellPrice: 0 });
    expect(getItem('snowflake')).toMatchObject({ tradable: false, sellPrice: 0 });
    // A little better than a Common Crate (BALANCE.md "Winter event")
    expect(Math.round(expectedCrateValue(getCrate('crate_gift')!))).toBeGreaterThan(expectedCrateValue(getCrate('crate_common')!));
  });
});

describe('winter event (database)', () => {
  useTestDatabase();
  const OLD = new Date(Date.now() - 30 * 86_400_000);
  const P = '100000000000000021';

  it('the snowflake shop: pays in snowflakes, each cosmetic once, closed after the event', async () => {
    await User.create({ _id: P, createdAt: OLD, inventory: { snowflake: 200 } });
    await buyWinter(P, 'crate_gift', DURING);
    await buyWinter(P, 'badge_winter_2026', DURING);
    await expect(buyWinter(P, 'badge_winter_2026', DURING)).rejects.toThrow(/already have/);
    await expect(buyWinter(P, 'bg_winter_2026', DURING)).rejects.toThrow(/need 150 snowflakes/);
    await expect(buyWinter(P, 'crate_gift', AFTER)).rejects.toThrow(/over/);
    const u = await User.findById(P).lean();
    const inv = u!.inventory as unknown as Record<string, number>;
    expect(inv.snowflake).toBe(80);
    expect(inv.crate_gift).toBe(1);
    expect(u!.cosmetics?.owned).toEqual(['badge_winter_2026']);
  });

  it('snowflake drops have their own daily cap, separate from coin drops', async () => {
    await User.create({ _id: P, createdAt: OLD });
    const now = new Date();
    const snowDrop = () => Drop.create({ guildId: 'g', channelId: 'c', coins: 0, item: 'snowflake', qty: 3, expiresAt: new Date(now.getTime() + 60_000) });
    for (let i = 0; i < winterRules.dailyGrabCap; i++) await grabDrop(String((await snowDrop())._id), P, now);
    await expect(grabDrop(String((await snowDrop())._id), P, now)).rejects.toThrow(/snowflake drops today/);
    // Coin drops still work: a different counter
    const coinDrop = await Drop.create({ guildId: 'g', channelId: 'c', coins: 500, expiresAt: new Date(now.getTime() + 60_000) });
    await grabDrop(String(coinDrop._id), P, now);
    const u = await User.findById(P).lean();
    expect((u!.inventory as unknown as Record<string, number>).snowflake).toBe(3 * winterRules.dailyGrabCap);
    expect(u!.drops?.count).toBe(1);
  });
});
