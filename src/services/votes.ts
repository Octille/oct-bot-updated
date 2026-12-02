import { createHmac, timingSafeEqual } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { Schema, model } from 'mongoose';
import type { Client } from 'discord.js';
import { env } from '../config/env';
import { voteRules } from '../content/votes';
import { computeVote, canCount, isVoteWeekend, partyTarget, type VoteOutcome, type VoteState } from '../game/votes';
import { embed } from '../lib/embeds';
import { titleIcon } from '../lib/icons';
import { logError, logInfo } from '../lib/logger';
import { GuildSettings } from '../models/GuildSettings';
import { MemberLevel } from '../models/MemberLevel';
import { User } from '../models/User';
import { altBlocker } from './antiAlt';
import { apply } from './economy';
import { EconomyError } from '../lib/errors';
import { weekNumber } from './quests';
import { activePlayers } from './raids';
import { healthResponse } from './monitor';

/**
 * top.gg votes (docs/TOPGG.md). A vote arrives by webhook (signed with our secret), or a player asks
 * with "Check vote" when a webhook went missing (top.gg v1 API). Both give the vote's own time, and
 * creditVote() counts it with one atomic update that only succeeds if no vote was counted within 11
 * hours before it. top.gg allows one vote per 12 hours, so the same vote is never rewarded twice
 * (webhook retries, a webhook racing the button, two button presses), and the next one always counts.
 */

const DAY = 86_400_000;

/** Votes from a server's active players this week (one document per server and week). */
const votePartySchema = new Schema(
  {
    guildId: { type: String, required: true },
    week: { type: Number, required: true },
    votes: { type: Number, default: 0 },
    rewarded: { type: Boolean, default: false },
  },
  { collection: 'vote_parties', timestamps: true, versionKey: false },
);
votePartySchema.index({ guildId: 1, week: 1 }, { unique: true });
export const VoteParty = model('VoteParty', votePartySchema);

export type CreditResult =
  | { ok: true; outcome: VoteOutcome; level: number }
  | { ok: false; reason: 'counted' | 'not-eligible'; message?: string };

/**
 * Counts a vote for `userId` if it hasn't been counted yet. `now` is when the vote was cast (top.gg
 * says), so retries and late checks of the same vote compare equal.
 */
export async function creditVote(client: Client | null, userId: string, opts: { via: 'webhook' | 'check'; weekend?: boolean | null }, now = new Date()): Promise<CreditResult> {
  const profile = await User.findById(userId).lean();
  // Votes only add bonuses: people without a profile, or caught by the anti-alt rules, just don't get them
  const blocked = profile ? altBlocker(userId, profile, 'You') : 'Play OctBot first (try /menu): vote rewards start a few days after your first game.';
  if (blocked) return { ok: false, reason: 'not-eligible', message: blocked };
  const state: Partial<VoteState> = profile!.vote ?? {};
  if (!canCount(state.lastAt, now, voteRules.webhookWindowMs)) return { ok: false, reason: 'counted' };

  const inventory = (profile!.inventory ?? {}) as Record<string, number>;
  const outcome = computeVote({
    lastAt: state.lastAt ?? null, streak: state.streak ?? 0, best: state.best ?? 0, lastDay: state.lastDay ?? -1, month: state.month ?? null, monthDays: state.monthDays ?? [],
  }, now, { weekend: opts.weekend ?? isVoteWeekend(now), freezes: inventory.streak_freeze ?? 0 });
  try {
    await apply(userId, {
      items: outcome.items,
      addToSet: { 'cosmetics.owned': outcome.cosmetics },
      set: { 'vote.lastAt': now, 'vote.streak': outcome.streak, 'vote.best': outcome.best, 'vote.lastDay': Math.floor(now.getTime() / DAY), 'vote.month': outcome.month, 'vote.monthDays': outcome.monthDays },
      inc: { 'vote.total': 1 },
      // Only if nobody counted a vote since we read the profile: the guard against double rewards
      where: { 'vote.lastAt': state.lastAt ?? null },
    }, { source: 'vote', meta: { via: opts.via, weekend: outcome.weekend } });
  } catch (err) {
    if (err instanceof EconomyError) return { ok: false, reason: 'counted' };
    throw err;
  }
  void countForParties(client, userId, now).catch((err) => logError('vote party', err));
  return { ok: true, outcome, level: profile!.account?.level ?? 0 };
}

/* ── Server vote parties ──────────────────────────────────────────────────────────────── */

/**
 * A vote counts toward the party of every server the voter was active in this week. When a server's
 * votes reach its target (scaled to its active players), everyone active there gets a Vote Crate,
 * once per player per week across all servers (anti-alt rules apply).
 */
async function countForParties(client: Client | null, userId: string, now: Date): Promise<void> {
  const week = weekNumber(now);
  const since = new Date(now.getTime() - 7 * DAY);
  const servers = await MemberLevel.find({ userId, updatedAt: { $gte: since } }, { guildId: 1 }, { lean: true }).limit(25);
  for (const { guildId } of servers) {
    const party = await VoteParty.findOneAndUpdate({ guildId, week }, { $inc: { votes: 1 } }, { upsert: true, new: true, lean: true });
    if (!party || party.rewarded || party.votes < partyTarget(await activePlayers(guildId, now))) continue;
    // Exactly one vote flips it (the guard), so the party pays out once
    const claimed = await VoteParty.updateOne({ guildId, week, rewarded: false }, { $set: { rewarded: true } });
    if (claimed.modifiedCount) await rewardParty(client, guildId, week, party.votes, now);
  }
}

async function rewardParty(client: Client | null, guildId: string, week: number, votes: number, now: Date): Promise<void> {
  const since = new Date(now.getTime() - 7 * DAY);
  const members = await MemberLevel.find({ guildId, updatedAt: { $gte: since } }, { userId: 1 }, { lean: true });
  let paid = 0;
  for (const { userId } of members) {
    const profile = await User.findById(userId, { createdAt: 1 }, { lean: true });
    if (!profile || altBlocker(userId, profile, 'You', now.getTime())) continue;
    try {
      await apply(userId, { items: { crate_vote: 1 }, set: { 'vote.partyWeek': week }, where: { 'vote.partyWeek': { $ne: week } } }, { source: 'vote.party', meta: { guildId, week } });
      paid++;
    } catch (err) {
      if (!(err instanceof EconomyError)) logError('vote party reward', err);
    }
  }
  logInfo('vote party', `${guildId} week ${week}: ${votes} votes, ${paid} crate(s)`);
  const channelId = (await GuildSettings.findById(guildId, { 'events.channelId': 1 }, { lean: true }))?.events?.channelId;
  const channel = channelId && client ? await client.channels.fetch(channelId).catch(() => null) : null;
  if (channel?.isSendable() && paid) {
    await channel.send({ embeds: [embed('events').setTitle(`${titleIcon('badge_vote')} Vote party!`).setDescription(
      `This server voted for OctBot **${votes} times** this week. **${paid}** active player${paid === 1 ? '' : 's'} got a **Vote Crate**. Thank you!\n-# \`/vote\` to vote and see your streak.`,
    )] }).catch(() => undefined);
  }
}

/** This week's party for a server: votes so far and the target. */
export async function partyProgress(guildId: string, now = new Date()): Promise<{ votes: number; target: number; rewarded: boolean }> {
  const party = await VoteParty.findOne({ guildId, week: weekNumber(now) }, null, { lean: true });
  return { votes: party?.votes ?? 0, target: partyTarget(await activePlayers(guildId, now)), rewarded: !!party?.rewarded };
}

/* ── top.gg v1 API (the "Check vote" fallback) ────────────────────────────────────────── */

export const TOPGG_API = 'https://top.gg/api/v1';

/**
 * This user's current vote (cast in the last 12 hours): when, and whether it's a weekend vote
 * (weight 2). null: no vote; 'error': top.gg couldn't be asked.
 */
export async function topggVote(userId: string): Promise<{ at: Date; weekend: boolean } | null | 'error'> {
  if (!env.TOPGG_TOKEN) return 'error';
  try {
    const res = await fetch(`${TOPGG_API}/projects/@me/votes/${encodeURIComponent(userId)}?source=discord`, { headers: { authorization: `Bearer ${env.TOPGG_TOKEN}` }, signal: AbortSignal.timeout(5_000) });
    if (res.status === 404) return null;
    if (!res.ok) {
      logInfo('topgg', `vote check answered ${res.status}`);
      return 'error';
    }
    const v = (await res.json()) as { created_at?: string; expires_at?: string; weight?: number | string };
    if (!v.created_at || (v.expires_at && new Date(v.expires_at) <= new Date())) return null;
    return { at: new Date(v.created_at), weekend: Number(v.weight) >= 2 };
  } catch {
    return 'error';
  }
}

/* ── Webhook ──────────────────────────────────────────────────────────────────────────── */

/** Same length and bytes, compared in constant time. */
export function authorized(header: string | undefined, secret: string): boolean {
  if (!header || !secret) return false;
  const a = Buffer.from(header);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * top.gg v1 webhooks: `x-topgg-signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">`,
 * rejected when older than 5 minutes (replays).
 */
export function signatureValid(rawBody: string, header: string | undefined, secret: string, now = Date.now()): boolean {
  if (!header || !secret) return false;
  const parts = Object.fromEntries(header.split(',').map((p) => p.trim().split('=') as [string, string]));
  const t = Number(parts.t);
  if (!Number.isFinite(t) || !parts.v1 || Math.abs(now / 1000 - t) > 300) return false;
  const expected = createHmac('sha256', secret).update(`${parts.t}.${rawBody}`).digest('hex');
  return authorized(parts.v1, expected);
}

/** A vote from either webhook format (v1 `vote.create` or legacy v0), or a test, or nothing usable. */
export type ParsedWebhook = { kind: 'vote'; userId: string; weekend: boolean | null; at: Date | null } | { kind: 'test'; userId: string } | null;

export function parseWebhook(body: unknown): ParsedWebhook {
  const b = body as {
    type?: string; bot?: string; user?: string; isWeekend?: boolean;
    data?: { weight?: number; created_at?: string; project?: { platform_id?: string }; user?: { platform_id?: string } };
  } | null;
  const snowflake = (s: unknown): s is string => typeof s === 'string' && /^\d{17,20}$/.test(s);
  if (b?.type === 'vote.create' || b?.type === 'webhook.test') {
    const userId = b.data?.user?.platform_id;
    if (b.data?.project?.platform_id !== voteRules.botId || !snowflake(userId)) return null;
    if (b.type === 'webhook.test') return { kind: 'test', userId };
    const at = b.data?.created_at ? new Date(b.data.created_at) : null;
    return { kind: 'vote', userId, weekend: typeof b.data?.weight === 'number' ? b.data.weight >= 2 : null, at: at && !Number.isNaN(at.getTime()) ? at : null };
  }
  // Legacy v0: { bot, user, type: 'upvote' | 'test', isWeekend }
  if (b?.bot !== voteRules.botId || !snowflake(b.user)) return null;
  if (b.type === 'test') return { kind: 'test', userId: b.user };
  return { kind: 'vote', userId: b.user, weekend: typeof b.isWeekend === 'boolean' ? b.isWeekend : null, at: null };
}

/**
 * The caller's IP for rate limiting. Requests come through Caddy (the bot's port isn't open to the
 * internet), which puts the real address first in X-Forwarded-For.
 */
export function clientIp(forwarded: string | string[] | undefined, remote: string | undefined): string {
  const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim();
  return first || remote || '?';
}

/** Requests per IP per minute (a few hundred IPs at most: the map is pruned each minute). */
export class RateLimiter {
  private readonly hits = new Map<string, number>();
  private windowStart = 0;
  constructor(private readonly perMinute: number) {}
  allow(ip: string, now = Date.now()): boolean {
    if (now - this.windowStart >= 60_000) {
      this.hits.clear();
      this.windowStart = now;
    }
    const n = (this.hits.get(ip) ?? 0) + 1;
    this.hits.set(ip, n);
    return n <= this.perMinute;
  }
}

let server: Server | null = null;

/**
 * Listens for top.gg's vote webhook on TOPGG_WEBHOOK_PORT (POST /topgg), when TOPGG_WEBHOOK_AUTH is
 * set. Answers right away (top.gg retries on errors) and counts the vote after.
 */
export function startVoteWebhook(getClient: () => Client, onVote: (userId: string, result: CreditResult) => Promise<void>): void {
  const secret = env.TOPGG_WEBHOOK_AUTH;
  if (!secret || server) return;
  const limiter = new RateLimiter(voteRules.webhookPerMinute);
  server = createServer((req, res) => {
    const ip = clientIp(req.headers['x-forwarded-for'], req.socket.remoteAddress);
    // For an external uptime monitor (the only open port); says nothing beyond up or down
    if (req.method === 'GET' && req.url === '/health') {
      if (!limiter.allow(ip)) return void res.writeHead(429).end();
      const h = healthResponse();
      return void res.writeHead(h.status, { 'content-type': 'text/plain' }).end(h.status === 200 ? (h.body.includes('YouTube') ? 'ok · YouTube is having trouble' : 'ok') : 'down');
    }
    if (req.method !== 'POST' || req.url !== '/topgg') return void res.writeHead(404).end();
    if (!limiter.allow(ip)) return void res.writeHead(429).end();
    const signature = req.headers['x-topgg-signature'];
    // Legacy webhooks send the secret itself; v1 webhooks sign the body (checked once it's read)
    if (!signature && !authorized(req.headers.authorization, secret)) return void res.writeHead(401).end();
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > voteRules.webhookMaxBytes) {
        res.writeHead(413).end();
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      if (res.headersSent) return;
      const raw = Buffer.concat(chunks).toString('utf8');
      if (typeof signature === 'string' && !signatureValid(raw, signature, secret)) return void res.writeHead(401).end();
      let parsed: ParsedWebhook;
      try {
        parsed = parseWebhook(JSON.parse(raw));
      } catch {
        return void res.writeHead(400).end();
      }
      if (!parsed) return void res.writeHead(400).end();
      res.writeHead(204).end();
      if (parsed.kind === 'test') {
        logInfo('topgg', `test webhook received for ${parsed.userId} (not rewarded)`);
        return;
      }
      const { userId } = parsed;
      creditVote(getClient(), userId, { via: 'webhook', weekend: parsed.weekend }, parsed.at ?? new Date())
        .then((result) => onVote(userId, result))
        .catch((err) => logError('topgg vote', err));
    });
  });
  server.on('error', (err) => logError('topgg webhook', err));
  server.listen(env.TOPGG_WEBHOOK_PORT, '0.0.0.0', () => logInfo('topgg', `vote webhook on :${env.TOPGG_WEBHOOK_PORT}/topgg`));
}

export function stopVoteWebhook(): void {
  server?.close();
  server = null;
}

/* ── "You can vote again" DMs (the hourly reminders job) ──────────────────────────────── */

/** Players who opted in and can vote again, marked so each vote gets one reminder. */
export async function claimDueVoteReminders(now = new Date()): Promise<string[]> {
  const cutoff = new Date(now.getTime() - voteRules.cooldownMs);
  const due: string[] = [];
  const cursor = User.find({ 'settings.voteReminders': true, 'vote.lastAt': { $ne: null, $lte: cutoff } }, { 'vote.lastAt': 1, 'vote.remindedFor': 1 }, { lean: true }).cursor();
  for await (const u of cursor) {
    const lastAt = u.vote?.lastAt;
    if (!lastAt || (u.vote?.remindedFor && new Date(u.vote.remindedFor).getTime() === new Date(lastAt).getTime())) continue;
    const res = await User.updateOne({ _id: u._id, 'vote.lastAt': lastAt, 'vote.remindedFor': { $ne: lastAt } }, { $set: { 'vote.remindedFor': lastAt } });
    if (res.modifiedCount) due.push(String(u._id));
  }
  return due;
}
