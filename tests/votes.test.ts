import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/logger', () => ({ logError: vi.fn(), logInfo: vi.fn(), logNotice: vi.fn() }));

import { useTestDatabase } from './helpers/db';
import { voteRules, monthBadgeId, monthBadges } from '../src/content/votes';
import { getItem } from '../src/content/items';
import { getCosmetic } from '../src/content/cosmetics';
import { canCount, computeVote, isVoteWeekend, nextVoteAt, partyTarget, type VoteState } from '../src/game/votes';
import { rows } from '../src/game/income';
import { User } from '../src/models/User';
import { MemberLevel } from '../src/models/MemberLevel';
import { createHmac } from 'node:crypto';
import { authorized, clientIp, creditVote, parseWebhook, RateLimiter, signatureValid, VoteParty } from '../src/services/votes';
import { voteButton } from '../src/ui/vote';

const DAY = 86_400_000;
const at = (iso: string) => new Date(iso);
const fresh: VoteState = { lastAt: null, streak: 0, best: 0, lastDay: -1, month: null, monthDays: [] };
const day = (d: Date) => Math.floor(d.getTime() / DAY);

describe('what a vote earns', () => {
  it('a Vote Crate, two on top.gg weekends', () => {
    expect(computeVote(fresh, at('2026-12-02T10:00Z'), { weekend: false, freezes: 0 }).items).toEqual({ crate_vote: 1 });
    expect(computeVote(fresh, at('2026-12-05T10:00Z'), { weekend: true, freezes: 0 }).items).toEqual({ crate_vote: 2 });
    expect(isVoteWeekend(at('2026-12-04T12:00Z'))).toBe(true); // Friday
    expect(isVoteWeekend(at('2026-12-07T12:00Z'))).toBe(false); // Monday
  });

  it('the streak counts days in a row; two votes on one day keep it; a missed day breaks it', () => {
    const d1 = at('2026-12-02T08:00Z');
    const s1 = computeVote(fresh, d1, { weekend: false, freezes: 0 });
    const state = (o: ReturnType<typeof computeVote>, when: Date): VoteState => ({ lastAt: when, streak: o.streak, best: o.best, lastDay: day(when), month: o.month, monthDays: o.monthDays });
    const sameDay = computeVote(state(s1, d1), at('2026-12-02T20:00Z'), { weekend: false, freezes: 0 });
    expect(sameDay.streak).toBe(1);
    const next = computeVote(state(s1, d1), at('2026-12-03T09:00Z'), { weekend: false, freezes: 0 });
    expect(next.streak).toBe(2);
    expect(computeVote(state(next, at('2026-12-03T09:00Z')), at('2026-12-05T09:00Z'), { weekend: false, freezes: 0 }).streak).toBe(1);
  });

  it('streak freezes save the vote streak too (one per missed day)', () => {
    const s: VoteState = { ...fresh, lastAt: at('2026-12-01T09:00Z'), streak: 5, best: 5, lastDay: day(at('2026-12-01T09:00Z')) };
    const o = computeVote(s, at('2026-12-04T09:00Z'), { weekend: false, freezes: 2 });
    expect(o.streak).toBe(6);
    expect(o.freezesUsed).toBe(2);
    expect(o.items.streak_freeze).toBe(-2);
    expect(computeVote(s, at('2026-12-04T09:00Z'), { weekend: false, freezes: 1 }).streak).toBe(1); // not enough freezes: none used
  });

  it('streak milestones: Rare Crate at 7, Loyal Voter at 14, Epic Crate + background at 30, once each', () => {
    const reach = (n: number) => computeVote({ ...fresh, lastAt: at('2026-12-01T09:00Z'), streak: n - 1, best: n - 1, lastDay: day(at('2026-12-01T09:00Z')) }, at('2026-12-02T09:00Z'), { weekend: false, freezes: 0 });
    expect(reach(7).items).toEqual({ crate_vote: 1, crate_rare: 1 });
    expect(reach(14).cosmetics).toEqual(['title_loyal_voter']);
    expect(reach(30).items).toEqual({ crate_vote: 1, crate_epic: 1 });
    expect(reach(30).cosmetics).toEqual(['bg_loyal_voter']);
    expect(reach(8).milestones).toEqual([]);
    // A second vote on the milestone day doesn't repeat it
    const s7: VoteState = { ...fresh, lastAt: at('2026-12-02T09:00Z'), streak: 7, best: 7, lastDay: day(at('2026-12-02T09:00Z')) };
    expect(computeVote(s7, at('2026-12-02T21:00Z'), { weekend: false, freezes: 0 }).items).toEqual({ crate_vote: 1 });
  });

  it('the monthly badge on the 20th voting day of a month, once, and only that month\'s', () => {
    const now = at('2026-12-25T09:00Z');
    const days19 = Array.from({ length: 19 }, (_, i) => day(at('2026-12-01T00:00Z')) + i);
    const s: VoteState = { ...fresh, lastAt: at('2026-12-24T09:00Z'), streak: 1, best: 1, lastDay: day(at('2026-12-24T09:00Z')), month: '2026-12', monthDays: days19 };
    const o = computeVote(s, now, { weekend: false, freezes: 0 });
    expect(o.monthBadge).toBe('badge_vote_2026_12');
    expect(o.cosmetics).toContain('badge_vote_2026_12');
    const again = computeVote({ ...s, monthDays: o.monthDays }, at('2026-12-26T09:00Z'), { weekend: false, freezes: 0 });
    expect(again.monthBadge).toBeNull();
    // A new month starts from zero
    expect(computeVote({ ...s, monthDays: o.monthDays }, at('2027-01-01T09:00Z'), { weekend: false, freezes: 0 }).monthDays).toHaveLength(1);
    expect(getCosmetic(monthBadgeId('2027-01'))).toMatchObject({ kind: 'badge', name: 'Voter · January 2027', exclusive: 'vote' });
    expect(monthBadges().every((b) => getCosmetic(b.id)?.price === 0)).toBe(true);
  });

  it('vote crates can\'t be traded, gifted or sold', () => {
    expect(getItem('crate_vote')).toMatchObject({ tradable: false, sellPrice: 0 });
  });

  it('votes are 5–10% of a day\'s income at every stage', () => {
    for (const r of rows()) {
      const share = r.sources.vote / r.total;
      expect(share, r.name).toBeGreaterThan(0.05);
      expect(share, r.name).toBeLessThan(0.1);
    }
  });
});

describe('counting windows and the server party target', () => {
  it('a vote counts if none was counted within 11h before it (votes are 12h apart)', () => {
    const last = at('2026-12-02T00:00Z');
    expect(canCount(last, last, voteRules.webhookWindowMs)).toBe(false); // the same vote again
    expect(canCount(last, at('2026-12-02T10:59Z'), voteRules.webhookWindowMs)).toBe(false);
    expect(canCount(last, at('2026-12-02T12:00Z'), voteRules.webhookWindowMs)).toBe(true);
    expect(canCount(null, at('2026-12-02T11:30Z'), voteRules.webhookWindowMs)).toBe(true);
    expect(nextVoteAt(last, at('2026-12-02T03:00Z'))).toEqual(at('2026-12-02T12:00Z'));
  });

  it('party target scales with active players (at least 10 votes)', () => {
    expect(partyTarget(1)).toBe(10);
    expect(partyTarget(10)).toBe(30);
  });

  it('the /menu vote button: "Vote ready" with the streak, a countdown after voting', () => {
    const now = at('2026-12-02T03:00Z');
    expect(voteButton({ lastAt: null, streak: 4 }, now).toJSON()).toMatchObject({ label: 'Vote ready · 4-day streak', url: 'https://top.gg/bot/741776473613926490/vote' });
    expect(voteButton({ lastAt: at('2026-12-02T00:00Z'), streak: 4 }, now).toJSON()).toMatchObject({ label: 'Vote again in 9h', disabled: true });
  });
});

describe('the webhook', () => {
  it('v1 signatures: HMAC of "<t>.<body>", fresh (5 minutes), exact', () => {
    const body = '{"type":"vote.create"}';
    const t = 1_800_000_000;
    const sig = (secret: string, ts = t, b = body) => `t=${ts},v1=${createHmac('sha256', secret).update(`${ts}.${b}`).digest('hex')}`;
    expect(signatureValid(body, sig('whs'), 'whs', t * 1000)).toBe(true);
    expect(signatureValid(body, sig('other'), 'whs', t * 1000)).toBe(false);
    expect(signatureValid(`${body} `, sig('whs'), 'whs', t * 1000)).toBe(false); // body changed
    expect(signatureValid(body, sig('whs'), 'whs', (t + 301) * 1000)).toBe(false); // replayed later
    expect(signatureValid(body, undefined, 'whs', t * 1000)).toBe(false);
  });

  it('reads v1 vote.create / webhook.test and legacy v0 payloads, only for OctBot', () => {
    const v1 = (type: string, platformId = '741776473613926490', weight = 2) => ({ type, data: { weight, created_at: '2026-12-05T10:00:00Z', project: { platform_id: platformId }, user: { platform_id: '460509056487129090' } } });
    expect(parseWebhook(v1('vote.create'))).toEqual({ kind: 'vote', userId: '460509056487129090', weekend: true, at: at('2026-12-05T10:00:00Z') });
    expect(parseWebhook(v1('vote.create', '741776473613926490', 1))).toMatchObject({ weekend: false });
    expect(parseWebhook(v1('webhook.test'))).toEqual({ kind: 'test', userId: '460509056487129090' });
    expect(parseWebhook(v1('vote.create', '1'))).toBeNull(); // another project
    expect(parseWebhook({ bot: '741776473613926490', user: '460509056487129090', type: 'upvote', isWeekend: false })).toEqual({ kind: 'vote', userId: '460509056487129090', weekend: false, at: null });
    expect(parseWebhook({ bot: '741776473613926490', user: 'x', type: 'upvote' })).toBeNull();
  });

  it('checks the Authorization secret exactly', () => {
    expect(authorized('s3cret', 's3cret')).toBe(true);
    expect(authorized('s3cret ', 's3cret')).toBe(false);
    expect(authorized(undefined, 's3cret')).toBe(false);
    expect(authorized('x', '')).toBe(false);
  });

  it('rate limits by the caller\'s real IP (first in X-Forwarded-For, set by Caddy)', () => {
    expect(clientIp('203.0.113.7, 172.18.0.5', '172.18.0.5')).toBe('203.0.113.7');
    expect(clientIp(undefined, '172.18.0.5')).toBe('172.18.0.5');
    expect(clientIp(['198.51.100.2'], undefined)).toBe('198.51.100.2');
  });

  it('rate-limits per IP per minute', () => {
    const l = new RateLimiter(2);
    expect([l.allow('a', 0), l.allow('a', 1), l.allow('a', 2), l.allow('b', 3)]).toEqual([true, true, false, true]);
    expect(l.allow('a', 60_001)).toBe(true);
  });
});

describe('crediting votes (database)', () => {
  useTestDatabase();
  const OLD = new Date(Date.now() - 30 * DAY);
  const VOTER = '100000000000000001'; // an old Discord account (snowflake from 2015)

  it('never rewards a vote twice: webhook retries and "Check vote" racing each other', async () => {
    await User.create({ _id: VOTER, createdAt: OLD });
    const now = new Date();
    const results = await Promise.all([
      creditVote(null, VOTER, { via: 'webhook', weekend: false }, now),
      creditVote(null, VOTER, { via: 'webhook', weekend: false }, now),
      creditVote(null, VOTER, { via: 'check', weekend: false }, now),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    const u = await User.findById(VOTER).lean();
    expect((u!.inventory as unknown as Record<string, number>).crate_vote).toBe(1);
    expect(u!.vote?.total).toBe(1);
    // Hours later "Check vote" gets the same vote from top.gg (same time): already counted
    expect(await creditVote(null, VOTER, { via: 'check', weekend: false }, now)).toMatchObject({ ok: false, reason: 'counted' });
    // The next vote, 12h later, counts
    expect((await creditVote(null, VOTER, { via: 'webhook', weekend: false }, new Date(now.getTime() + 12 * 3_600_000))).ok).toBe(true);
  });

  it('anti-alt: brand-new Discord accounts and people without a profile get no rewards (nothing is taken away)', async () => {
    // A snowflake made today: the account-age rule (the profile-age one is set per bot in .env)
    const newAccount = String((BigInt(Date.now() - 1_420_070_400_000) << 22n));
    await User.create({ _id: newAccount, createdAt: OLD });
    expect(await creditVote(null, newAccount, { via: 'webhook', weekend: false })).toMatchObject({ ok: false, reason: 'not-eligible' });
    expect(await creditVote(null, '100000000000000002', { via: 'webhook', weekend: false })).toMatchObject({ ok: false, reason: 'not-eligible' });
    expect(await User.findById('100000000000000002')).toBeNull(); // no profile is created by voting
  });

  it('a server vote party pays every active player there once a week', async () => {
    // A fixed Monday 00:00 UTC, so the 4.5 days of votes stay in one party week whatever day the test runs
    const MONDAY = Date.parse('2026-12-07T00:00:00Z');
    const players = ['100000000000000011', '100000000000000012', '100000000000000013'];
    for (const id of players) {
      await User.create({ _id: id, createdAt: OLD });
      // Active that week: dated on the Monday the votes start
      await MemberLevel.collection.insertOne({ guildId: 'g1', userId: id, xp: 10, createdAt: new Date(MONDAY), updatedAt: new Date(MONDAY) } as never);
    }
    // 3 active players → target 10 votes: 10 votes from one player over 5 days
    let t = MONDAY;
    for (let i = 0; i < 10; i++, t += 12 * 3_600_000 + 1) await creditVote(null, players[0]!, { via: 'webhook', weekend: false }, new Date(t));
    await new Promise((r) => setTimeout(r, 200));
    const party = await VoteParty.findOne({ guildId: 'g1' }).lean();
    expect(party?.rewarded).toBe(true);
    for (const id of players.slice(1)) expect(((await User.findById(id).lean())!.inventory as unknown as Record<string, number>).crate_vote, id).toBe(1);
  });
});
