import { env } from '../config/env';
import type { Crate } from './crates';

/**
 * Winter event 2026 (PLAN.md §13.1, BALANCE.md "Winter event"). Everything checks isWinter(now), so it
 * turns itself on and off by date: no job, nothing to clean up. The test bot can move the dates with
 * WINTER_START / WINTER_END.
 */
export const winterRules = {
  start: new Date(env.WINTER_START ?? '2026-12-18T00:00:00Z'),
  end: new Date(env.WINTER_END ?? '2027-01-02T00:00:00Z'),
  /** Snowflake drops: in drop channels, same chat rules as coin drops, their own rate and daily cap. */
  dropsPerHour: 2,
  dropSnowflakes: [2, 4] as [number, number],
  dailyGrabCap: 15,
  /** Snowflakes with every /daily. */
  dailyBonus: 3,
  /** Holiday boss (the Frost Giant, raid weeks inside the event): extra rewards for everyone who hit it. */
  bossSnowflakes: 10,
  bossTop3Snowflakes: 25,
  bossCrate: 'crate_gift',
} as const;

export function isWinter(now: Date | number = Date.now()): boolean {
  const t = new Date(now).getTime();
  return t >= winterRules.start.getTime() && t < winterRules.end.getTime();
}

/** The snowflake shop (/winter). Cosmetics are 'event' exclusives: never sold again or re-earnable. */
export const winterShop = [
  { id: 'crate_gift', kind: 'item', name: 'Gift Crate', price: 20 },
  { id: 'title_snowbound', kind: 'cosmetic', name: '"Snowbound" title', price: 60 },
  { id: 'badge_winter_2026', kind: 'cosmetic', name: 'Winter 2026 badge', price: 100 },
  { id: 'bg_winter_2026', kind: 'cosmetic', name: 'Winter 2026 card background', price: 150 },
] as const;

/** The Gift Crate: untradable, a little better than a Common Crate, with snowflakes inside during the event. */
export const giftCrate: Crate = {
  itemId: 'crate_gift', rarity: 'rare', rolls: 2,
  loot: [
    { weight: 60, coins: [2_000, 5_000] },
    { weight: 22, item: 'snowflake', qty: [3, 8] },
    { weight: 10, item: 'coin_boost', qty: [1, 1] },
    { weight: 8, item: 'luck_potion', qty: [1, 1] },
  ],
};
