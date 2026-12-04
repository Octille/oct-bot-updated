import { env } from '../config/env';

/**
 * top.gg vote rewards (docs/TOPGG.md, BALANCE.md "Votes"). top.gg's rules: voting may only add
 * bonuses, never lock anything or punish people who don't vote.
 */
export const voteRules = {
  /** The real bot's top.gg page (the test bot uses it too: it has none of its own). */
  botId: '741776473613926490',
  /** top.gg allows one vote every 12 hours. */
  cooldownMs: 12 * 3_600_000,
  /**
   * A vote counts if no vote was counted within this long before it (votes are compared by the time
   * top.gg says they were cast, at least 12h apart; the margin covers clock differences).
   */
  webhookWindowMs: 11 * 3_600_000,
  /** Vote Crates per vote (×2 on top.gg's weekend). */
  crates: 1,
  weekendMultiplier: 2,
  /** Vote streak milestones (days in a row with at least one vote). */
  streakRewards: {
    7: { items: { crate_rare: 1 } },
    14: { cosmetics: ['title_loyal_voter'] },
    30: { items: { crate_epic: 1 }, cosmetics: ['bg_loyal_voter'] },
  } as Record<number, { items?: Record<string, number>; cosmetics?: string[] }>,
  /** Vote on this many different days in a calendar month (UTC) for that month's badge. */
  monthlyDays: 20,
  /** Server vote party: votes needed in a week = max(partyMin, active players × partyPerPlayer). */
  partyMin: 10,
  partyPerPlayer: 3,
  /** Webhook: requests per IP per minute, and the largest body accepted. */
  webhookPerMinute: 60,
  webhookMaxBytes: 4_096,
} as const;

/** The vote link players get (/vote, reminders): octbot.xyz/vote, which forwards to top.gg's vote page. */
export const VOTE_URL = `${env.SITE_URL.replace(/\/$/, '')}/vote`;

/**
 * Vote Crate coins grow with level, so a vote stays worth the same share of a day's income
 * (about 6–7% for two votes a day; BALANCE.md). Items in it don't scale.
 */
export function voteCoinMult(level: number): number {
  return 1 + 0.15 * Math.max(0, level);
}

/** First month with a vote badge; badges exist for every month from here on (never sold, never re-earnable). */
const FIRST_BADGE_MONTH = { year: 2026, month: 12 };
const BADGE_MONTHS = 12 * 6;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "2026-12" for a date (UTC). */
export function monthKey(date: Date | number): string {
  const d = new Date(date);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function monthBadgeId(key: string): string {
  return `badge_vote_${key.replace('-', '_')}`;
}

/** The monthly vote badges as cosmetics (content/cosmetics.ts adds them). */
export function monthBadges(): { id: string; name: string }[] {
  return Array.from({ length: BADGE_MONTHS }, (_, i) => {
    const m = FIRST_BADGE_MONTH.month - 1 + i;
    const year = FIRST_BADGE_MONTH.year + Math.floor(m / 12);
    const month = m % 12;
    return { id: monthBadgeId(`${year}-${String(month + 1).padStart(2, '0')}`), name: `Voter · ${MONTHS[month]} ${year}` };
  });
}
