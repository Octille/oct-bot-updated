import { dropRules } from '../content/events';
import { dayNumber } from '../game/streaks';
import { UserError } from '../lib/errors';
import { defaultRng, randInt, type Rng } from '../lib/rng';
import { Drop } from '../models/Events';
import { User } from '../models/User';
import { altBlocker } from './antiAlt';
import { winterRules } from '../content/winter';
import { apply, inTransaction, type Profile } from './economy';

/* Who has chatted in each channel recently, and when its last drop was (in memory). */
const chatters = new Map<string, Map<string, number>>();
const lastDrop = new Map<string, number>();

export function noteChatter(channelId: string, userId: string, now = Date.now()): number {
  const window = dropRules.chatWindowMinutes * 60_000;
  const seen = chatters.get(channelId) ?? new Map<string, number>();
  seen.set(userId, now);
  for (const [id, at] of seen) if (now - at > window) seen.delete(id);
  chatters.set(channelId, seen);
  if (chatters.size > 20_000) chatters.clear();
  return seen.size;
}

/** Whether this message spawns a drop: enough people chatting, the interval passed, then a roll. */
export function shouldDrop(channelId: string, distinctChatters: number, perHour: number, now = Date.now(), rng: Rng = defaultRng): boolean {
  if (distinctChatters < dropRules.minChatters) return false;
  const interval = 3_600_000 / Math.min(dropRules.maxPerHour, Math.max(1, perHour));
  if (now - (lastDrop.get(channelId) ?? 0) < interval) return false;
  if (rng.next() >= dropRules.chancePerMessage) return false;
  lastDrop.set(channelId, now);
  return true;
}

/** A snowflake drop (winter event): 2–4 snowflakes, its own daily cap. */
export async function createSnowDrop(guildId: string, channelId: string, rng: Rng = defaultRng, now = new Date()) {
  return Drop.create({
    guildId, channelId, coins: 0, item: 'snowflake', qty: randInt(winterRules.dropSnowflakes[0], winterRules.dropSnowflakes[1], rng),
    expiresAt: new Date(now.getTime() + dropRules.expireSeconds * 1000),
  });
}

export async function createDrop(guildId: string, channelId: string, rng: Rng = defaultRng, now = new Date()) {
  const crate = rng.next() < dropRules.crateChance;
  return Drop.create({
    guildId, channelId,
    coins: crate ? 0 : randInt(dropRules.coins[0], dropRules.coins[1], rng),
    item: crate ? 'crate_common' : null,
    expiresAt: new Date(now.getTime() + dropRules.expireSeconds * 1000),
  });
}

/**
 * Grabs a drop: one transaction claims it (first click wins), counts it against the daily cap and
 * pays out. If anything fails (already grabbed, over the cap) nothing moves.
 */
export async function grabDrop(dropId: string, userId: string, now = new Date()) {
  const profile = (await User.findById(userId, null, { lean: true })) as unknown as Profile | null;
  if (!profile) throw new UserError('Play something first (try `/daily`), then you can grab drops.');
  const alt = altBlocker(userId, profile, 'You', now.getTime());
  if (alt) throw new UserError(alt);
  const today = dayNumber(now);
  return inTransaction(async (session) => {
    const drop = await Drop.findOneAndUpdate(
      { _id: dropId, status: 'open', expiresAt: { $gt: now } },
      { $set: { status: 'claimed', claimedBy: userId } },
      { session, new: true, lean: true },
    );
    if (!drop) throw new UserError('Too slow! Someone already grabbed it (or it expired).');
    // Daily cap: same-day increment under the cap, or the first grab of a new day. Snowflake drops count separately
    const snow = drop.item === 'snowflake';
    const [dayKey, countKey, cap] = snow ? ['drops.snowDay', 'drops.snowCount', winterRules.dailyGrabCap] : ['drops.day', 'drops.count', dropRules.dailyCap];
    const same = await User.updateOne({ _id: userId, [dayKey]: today, [countKey]: { $lt: cap } }, { $inc: { [countKey]: 1 } }, { session });
    if (!same.modifiedCount) {
      const fresh = await User.updateOne({ _id: userId, [dayKey]: { $ne: today } }, { $set: { [dayKey]: today, [countKey]: 1 } }, { session });
      if (!fresh.modifiedCount) throw new UserError(`You've grabbed ${cap} ${snow ? 'snowflake drops' : 'drops'} today. Leave some for everyone else!`);
    }
    await apply(userId, { wallet: drop.coins || undefined, items: drop.item ? { [drop.item]: drop.qty ?? 1 } : undefined }, { source: snow ? 'winter.drop' : 'drop', session, meta: { dropId } });
    return drop;
  });
}

/** Expires open drops past their time. Only returns the ones this call actually expired. */
export async function expireDrops(now = new Date()) {
  const due = await Drop.find({ status: 'open', expiresAt: { $lte: now } }, { _id: 1 }, { lean: true });
  const expired = [];
  for (const d of due) {
    const doc = await Drop.findOneAndUpdate({ _id: d._id, status: 'open' }, { $set: { status: 'expired' } }, { new: true, lean: true });
    if (doc) expired.push(doc);
  }
  return expired;
}
