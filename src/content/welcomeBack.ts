/**
 * Welcome-back chests (docs/ECONOMY-REWORK.md 4 and 13.4): claimed after 3+ days away, at most one every
 * 14 days. About a day's income at each stage, so leaving on purpose doesn't pay. Converted veterans get
 * the veteran chest on their first visit since the relaunch (once ever). Non-veteran chests are locked from
 * /give, /gift, /trade and duels like starter rewards (services/antiAlt.ts).
 */
export type ChestTier = 'common' | 'rare' | 'epic' | 'veteran';

export const WELCOME_CHESTS: Record<ChestTier, { label: string; coins: number; items: Record<string, number>; xpDays?: number }> = {
  common: { label: 'Welcome-back chest', coins: 5_000, items: { crate_common: 1 } },
  rare: { label: 'Big welcome-back chest', coins: 15_000, items: { crate_rare: 1, streak_freeze: 1 } },
  epic: { label: 'Huge welcome-back chest', coins: 40_000, items: { crate_epic: 1 } },
  veteran: { label: 'Veteran welcome-back chest', coins: 40_000, items: { crate_epic: 1 }, xpDays: 3 },
};

export const welcomeBackRules = {
  /** Days away before a chest is offered. */
  minDaysAway: 3,
  /** At most one chest this often. */
  everyDays: 14,
  /** The veteran chest's XP bonus (+25%: services/progression.ts). */
  xpBonus: 0.25,
} as const;

/** Which chest for this many days away (null: not long enough). */
export function chestFor(daysAway: number): Exclude<ChestTier, 'veteran'> | null {
  if (daysAway >= 30) return 'epic';
  if (daysAway >= 7) return 'rare';
  if (daysAway >= welcomeBackRules.minDaysAway) return 'common';
  return null;
}
