import { chestFor, WELCOME_CHESTS, welcomeBackRules, type ChestTier } from '../content/welcomeBack';
import { dayNumber } from '../game/streaks';
import { UserError } from '../lib/errors';
import { User } from '../models/User';
import { altBlocker, lockedReward } from './antiAlt';
import { apply, type Profile } from './economy';

/**
 * Welcome back (content/welcomeBack.ts): offers a chest on the first command after 3+ days away (or a
 * veteran's first since the relaunch), at most once a day, and pays it when claimed. Only shown when the
 * player uses OctBot: never a DM.
 */
export interface Offer { tier: ChestTier; daysAway: number | null }

type Who = Pick<Profile, '_id' | 'createdAt' | 'migratedFromV2' | 'activity' | 'welcomeBack' | 'rewardLock'>;

/** The chest this profile (as the router has it, after today's touch) should be offered now, if any. */
export function chestDue(p: Who, now = new Date()): Offer | null {
  const today = dayNumber(now);
  const wb = p.welcomeBack;
  if (wb?.offeredDay === today) return null;
  if (altBlocker(p._id, p, 'You')) return null;
  if (p.migratedFromV2 && !wb?.veteranChest) return { tier: 'veteran', daysAway: null };
  // Only on the first visit of a new day (prevSeenDay is the day before today's), after 3+ days away
  const prev = p.activity?.prevSeenDay;
  if (p.activity?.lastSeenDay !== today || prev === null || prev === undefined) return null;
  const away = today - prev;
  const tier = chestFor(away);
  if (!tier) return null;
  const last = wb?.lastChestAt ? new Date(wb.lastChestAt).getTime() : 0;
  if (now.getTime() - last < welcomeBackRules.everyDays * 86_400_000) return null;
  return { tier, daysAway: away };
}

/** Records the offer (once a day): the Claim button pays this tier until the day ends. */
export async function offerChest(userId: string, offer: Offer, now = new Date()): Promise<boolean> {
  const today = dayNumber(now);
  const res = await User.updateOne(
    { _id: userId, 'welcomeBack.offeredDay': { $ne: today } },
    { $set: { 'welcomeBack.offeredDay': today, 'welcomeBack.pending': offer.tier } },
  );
  return res.modifiedCount === 1;
}

/** Pays today's offered chest, once. Veteran chests aren't locked; the others are, like starter rewards. */
export async function claimChest(userId: string, now = new Date()): Promise<ChestTier> {
  const p = (await User.findById(userId, { welcomeBack: 1, rewardLock: 1, activity: 1, migratedFromV2: 1 }).lean()) as Who | null;
  const tier = p?.welcomeBack?.pending as ChestTier | null | undefined;
  if (!p || !tier || p.welcomeBack?.offeredDay !== dayNumber(now)) throw new UserError('There is no chest to claim now (an offer lasts until the end of the day).');
  const chest = WELCOME_CHESTS[tier];
  const reward = { wallet: chest.coins, items: chest.items };
  const pay = tier === 'veteran' ? { ...reward, set: {} as Record<string, unknown> } : lockedReward(p, reward, now);
  const set: Record<string, unknown> = { ...pay.set, 'welcomeBack.pending': null, 'welcomeBack.lastChestAt': now };
  if (tier === 'veteran') {
    set['welcomeBack.veteranChest'] = true;
    set['welcomeBack.xpUntil'] = new Date(now.getTime() + (chest.xpDays ?? 0) * 86_400_000);
  }
  try {
    await apply(userId, { wallet: pay.wallet, items: pay.items, set, where: { 'welcomeBack.pending': tier } }, { source: `welcomeBack.${tier}` });
  } catch {
    throw new UserError('That chest was already claimed.');
  }
  return tier;
}
