import { monthBadgeId, monthKey, voteRules } from '../content/votes';
import { dayNumber } from './streaks';

/** A player's vote record (User.vote). */
export interface VoteState {
  lastAt: Date | null;
  streak: number;
  best: number;
  lastDay: number;
  month: string | null;
  monthDays: number[];
}

export interface VoteOutcome {
  streak: number;
  best: number;
  /** Streak freezes used to cover missed days (the same items that save the daily streak). */
  freezesUsed: number;
  /** Items and cosmetics this vote earns. */
  items: Record<string, number>;
  cosmetics: string[];
  /** Milestones reached with this vote (streak days), for the thank-you message. */
  milestones: number[];
  monthBadge: string | null;
  month: string;
  monthDays: number[];
  weekend: boolean;
}

/** Whether a vote can be counted now: no vote counted within `windowMs` (see voteRules). */
export function canCount(lastAt: Date | null | undefined, now: Date, windowMs: number): boolean {
  return !lastAt || now.getTime() - new Date(lastAt).getTime() >= windowMs;
}

/**
 * What a vote at `now` earns. Pure: the caller applies it atomically. The streak counts UTC days with
 * a vote; a second vote on the same day keeps it, a missed day breaks it unless a streak freeze covers
 * each missed day. Milestone rewards come once per streak (when it reaches that day).
 */
export function computeVote(state: VoteState, now: Date, opts: { weekend: boolean; freezes: number }): VoteOutcome {
  const today = dayNumber(now);
  const last = state.lastDay >= 0 ? state.lastDay : null;
  let streak: number;
  let freezesUsed = 0;
  if (last === today) streak = Math.max(1, state.streak);
  else if (last === today - 1) streak = state.streak + 1;
  else if (last !== null && state.streak > 0 && opts.freezes >= today - last - 1) {
    freezesUsed = today - last - 1;
    streak = state.streak + 1;
  } else streak = 1;

  const items: Record<string, number> = { crate_vote: voteRules.crates * (opts.weekend ? voteRules.weekendMultiplier : 1) };
  const cosmetics: string[] = [];
  const milestones: number[] = [];
  // Only when the streak grows to that day (a second vote the same day doesn't repeat it)
  const reward = streak > state.streak ? voteRules.streakRewards[streak] : undefined;
  if (reward) {
    milestones.push(streak);
    for (const [id, n] of Object.entries(reward.items ?? {})) items[id] = (items[id] ?? 0) + n;
    cosmetics.push(...(reward.cosmetics ?? []));
  }
  if (freezesUsed) items.streak_freeze = (items.streak_freeze ?? 0) - freezesUsed;

  const month = monthKey(now);
  const days = state.month === month ? state.monthDays : [];
  const monthDays = days.includes(today) ? days : [...days, today];
  const monthBadge = days.length < voteRules.monthlyDays && monthDays.length >= voteRules.monthlyDays ? monthBadgeId(month) : null;
  if (monthBadge) cosmetics.push(monthBadge);

  return { streak, best: Math.max(state.best, streak), freezesUsed, items, cosmetics, milestones, monthBadge, month, monthDays, weekend: opts.weekend };
}

/** top.gg's weekend bonus runs Friday to Sunday (UTC); used when top.gg doesn't say. */
export function isVoteWeekend(now: Date): boolean {
  const day = now.getUTCDay();
  return day === 5 || day === 6 || day === 0;
}

/** Votes a server needs in a week for its vote party. */
export function partyTarget(activePlayers: number): number {
  return Math.max(voteRules.partyMin, Math.ceil(activePlayers * voteRules.partyPerPlayer));
}

/** When the next vote opens, or null if it's open now. */
export function nextVoteAt(lastAt: Date | null | undefined, now: Date): Date | null {
  if (!lastAt) return null;
  const at = new Date(new Date(lastAt).getTime() + voteRules.cooldownMs);
  return at > now ? at : null;
}
