import { SnowflakeUtil } from 'discord.js';
import type { ClientSession } from 'mongoose';
import { antiAlt, dailyGiveLimit } from '../content/social';
import { dayNumber } from '../game/streaks';
import { UserError } from '../lib/errors';
import { coins } from '../lib/format';
import { User } from '../models/User';
import { env } from '../config/env';
import type { Profile } from './economy';
import { unlockLevel } from './progression';
import { inventoryOf } from './items';

const DAY = 86_400_000;

/** Discord account creation time, from the user id. */
export function accountCreated(userId: string): Date {
  // Non-snowflake ids only exist in tests; treat them as old accounts
  return /^\d{15,}$/.test(userId) ? new Date(Number(SnowflakeUtil.timestampFrom(userId))) : new Date(0);
}

/** The thresholds in force: content/social.ts, unless overridden by ANTI_ALT_* env vars. */
export function altThresholds(): { minAccountDays: number; minProfileDays: number } {
  return {
    minAccountDays: env.ANTI_ALT_DISCORD_DAYS ?? antiAlt.minAccountDays,
    minProfileDays: env.ANTI_ALT_PROFILE_DAYS ?? antiAlt.minProfileDays,
  };
}

/** Why this player can't send/receive or join, or null. `who` phrases the message. */
export function altBlocker(userId: string, profile: Pick<Profile, 'createdAt'> | null, who: 'You' | 'They', now = Date.now()): string | null {
  const { minAccountDays, minProfileDays } = altThresholds();
  const accountDays = (now - accountCreated(userId).getTime()) / DAY;
  if (accountDays < minAccountDays) {
    return `${who === 'You' ? 'Your' : 'Their'} Discord account must be at least ${minAccountDays} days old (${who === 'You' ? "yours is" : "theirs is"} ${Math.floor(accountDays)}).`;
  }
  const created = profile?.createdAt ? new Date(profile.createdAt).getTime() : now;
  const profileDays = (now - created) / DAY;
  if (profileDays < minProfileDays) {
    const ready = Math.ceil((minProfileDays * DAY - (now - created)) / 3_600_000);
    return `${who} need to have played OctBot for ${minProfileDays} days first (${who === 'You' ? 'you' : 'they'} can in about ${ready}h).`;
  }
  return null;
}

export function assertNotAlt(userId: string, profile: Pick<Profile, 'createdAt'> | null, who: 'You' | 'They'): void {
  const why = altBlocker(userId, profile, who);
  if (why) throw new UserError(why);
}

export function coinLimit(profile: Profile): number {
  return Math.min(dailyGiveLimit.maxCoins, dailyGiveLimit.coinsPerLevel * unlockLevel(profile));
}

/** What's left of today's allowance. */
export function allowanceLeft(profile: Profile, now = new Date()): { coins: number; items: number } {
  const today = dayNumber(now);
  const g = profile.giving;
  const sameDay = g?.day === today;
  return {
    coins: Math.max(0, coinLimit(profile) - (sameDay ? g?.coins ?? 0 : 0)),
    items: Math.max(0, dailyGiveLimit.items - (sameDay ? g?.items ?? 0 : 0)),
  };
}

/**
 * Uses part of today's allowance, atomically (inside the caller's transaction, so it only counts
 * if the transfer goes through). Throws a clear message if it would go over.
 */
export async function useAllowance(profile: Profile, add: { coins?: number; items?: number }, session?: ClientSession, now = new Date()): Promise<void> {
  const c = add.coins ?? 0;
  const i = add.items ?? 0;
  if (!c && !i) return;
  const today = dayNumber(now);
  const cap = coinLimit(profile);
  const over = async () => {
    // Read today's total fresh: the profile we were given may be from before earlier gifts
    const current = await User.findById(profile._id, { giving: 1, account: 1 }, { lean: true, session });
    const left = allowanceLeft({ ...profile, giving: current?.giving ?? profile.giving } as Profile, now);
    const parts = [c > left.coins ? `${coins(left.coins)} more in coins` : null, i > left.items ? `${left.items} more items` : null].filter(Boolean);
    return new UserError(`Daily giving limit: you can send ${parts.join(' and ')} today (resets at 00:00 UTC). Your coin limit grows with your level.`);
  };
  if (c > cap || i > dailyGiveLimit.items) throw await over();
  // Same day: add, but only if it stays within the limits
  const same = await User.updateOne(
    { _id: profile._id, 'giving.day': today, $expr: { $and: [
      { $lte: [{ $add: [{ $ifNull: ['$giving.coins', 0] }, c] }, cap] },
      { $lte: [{ $add: [{ $ifNull: ['$giving.items', 0] }, i] }, dailyGiveLimit.items] },
    ] } },
    { $inc: { 'giving.coins': c, 'giving.items': i } },
    { session },
  );
  if (same.modifiedCount) return;
  // A new day: start the count fresh
  const fresh = await User.updateOne(
    { _id: profile._id, 'giving.day': { $ne: today } },
    { $set: { 'giving.day': today, 'giving.coins': c, 'giving.items': i } },
    { session },
  );
  if (!fresh.modifiedCount) throw await over();
}

/* ── Reward lock: starter and welcome-back rewards can't be passed on right away ─────────── */

export const REWARD_LOCK_DAYS = 7;
/** The lock ends early once the player has been active on this many different days. */
export const REWARD_LOCK_ACTIVE_DAYS = 3;

type LockSource = Pick<Profile, 'rewardLock' | 'activity'>;

/** Coins and items still locked (none once the lock ended: after `until`, or 3+ active days). */
export function lockedRewards(p: Partial<LockSource>, now = new Date()): { coins: number; items: Record<string, number>; until: Date | null } {
  const lock = p.rewardLock;
  const until = lock?.until ? new Date(lock.until) : null;
  if (!until || until.getTime() <= now.getTime() || (p.activity?.daysActive ?? 0) >= REWARD_LOCK_ACTIVE_DAYS) return { coins: 0, items: {}, until: null };
  return { coins: lock?.coins ?? 0, items: { ...((lock?.items as Record<string, number> | undefined) ?? {}) }, until };
}

/**
 * Refuses to send coins or items that are still locked starter or welcome-back rewards: what's sent must
 * leave at least the locked amount behind (wallet + bank for coins).
 */
export function assertRewardsUnlocked(p: Partial<LockSource> & Pick<Profile, 'wallet' | 'bank' | 'inventory'>, out: { coins?: number; items?: Record<string, number> }, now = new Date()): void {
  const locked = lockedRewards(p, now);
  if (!locked.until) return;
  const when = `<t:${Math.floor(locked.until.getTime() / 1000)}:R> (or after ${REWARD_LOCK_ACTIVE_DAYS} days playing)`;
  if (out.coins && locked.coins > 0 && (p.wallet ?? 0) + (p.bank ?? 0) - out.coins < locked.coins) {
    throw new UserError(`${coins(locked.coins)} of your coins are starter rewards: they can be sent ${when}. You can still spend them.`);
  }
  for (const [itemId, qty] of Object.entries(out.items ?? {})) {
    const lockedQty = locked.items[itemId] ?? 0;
    if (!lockedQty) continue;
    const owned = inventoryOf(p as Profile)[itemId] ?? 0;
    if (owned - qty < lockedQty) throw new UserError(`That's a starter reward: it can be sent ${when}. You can still open or use it.`);
  }
}

/** The change that pays a locked reward: the coins and items, added to the lock, which runs 7 days from now. */
export function lockedReward(p: Partial<LockSource>, reward: { wallet?: number; items?: Record<string, number> }, now = new Date()): { wallet?: number; items?: Record<string, number>; set: Record<string, unknown> } {
  const current = lockedRewards(p, now);
  const items = { ...current.items };
  for (const [id, q] of Object.entries(reward.items ?? {})) items[id] = (items[id] ?? 0) + q;
  return {
    ...(reward.wallet ? { wallet: reward.wallet } : {}),
    ...(reward.items ? { items: reward.items } : {}),
    set: { 'rewardLock.coins': current.coins + (reward.wallet ?? 0), 'rewardLock.items': items, 'rewardLock.until': new Date(now.getTime() + REWARD_LOCK_DAYS * 86_400_000) },
  };
}
