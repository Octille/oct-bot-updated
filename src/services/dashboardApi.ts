import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { DiscordAPIError, PermissionFlagsBits, RESTJSONErrorCodes, type Client, type Guild } from 'discord.js';
import { z } from 'zod';
import { env } from '../config/env';
import { dropRules } from '../content/events';
import { chatXp } from '../content/levels';
import { logError, logInfo } from '../lib/logger';
import { DashboardSession } from '../models/DashboardSession';
import { GuildSettings } from '../models/GuildSettings';
import type { Settings } from '../ui/settings';
import { MODLOG_CATEGORIES, MODLOG_KEYS, canViewAuditLog, modLogCategories } from './auditLog';
import { RateLimiter } from './votes';

/**
 * The web dashboard's private API (website repo docs/ARCHITECTURE.md §3). Only the website calls it,
 * over the VM's internal Docker network: the port is never published and Caddy never routes to it.
 *
 * - Every request is signed: HMAC-SHA256 of "<timestamp>\n<METHOD>\n<path>\n<sha256(body)>" with
 *   DASHBOARD_API_SECRET, at most 60 seconds old. Anything else gets 401.
 * - Guild calls carry the session id, never a user id: the user comes from the session, so a bug in
 *   the website can't ask on someone else's behalf.
 * - Every guild call re-checks live that the bot is in the server and the user has Manage Server
 *   (fetched from Discord, not from a cache), before reading anything.
 * - Read-only (phase 2): nothing here changes a server's settings.
 */

const MAX_AGE_MS = 60_000;
const MAX_BODY = 16 * 1024;
const SESSION_DAYS = 7;
const IDLE_MS = 24 * 3_600_000;
/** lastSeenAt is only rewritten when it's this stale, so page loads don't each cost a database write. */
const TOUCH_MS = 5 * 60_000;

export function signature(secret: string, timestamp: string, method: string, path: string, body: string): string {
  const bodyHash = createHash('sha256').update(body).digest('hex');
  return createHmac('sha256', secret).update(`${timestamp}\n${method}\n${path}\n${bodyHash}`).digest('hex');
}

/** Whether a request is signed with our secret and recent enough. */
export function signedRequest(secret: string, headers: IncomingMessage['headers'], method: string, path: string, body: string, now = Date.now()): boolean {
  const timestamp = headers['x-octbot-timestamp'];
  const given = headers['x-octbot-signature'];
  if (typeof timestamp !== 'string' || typeof given !== 'string' || !/^\d{10,16}$/.test(timestamp)) return false;
  if (Math.abs(now - Number(timestamp)) > MAX_AGE_MS) return false;
  const expected = Buffer.from(signature(secret, timestamp, method, path, body));
  const actual = Buffer.from(given);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

const snowflake = z.string().regex(/^\d{17,20}$/);
const sessionId = z.string().regex(/^[0-9a-f]{64}$/);
const token = z.string().min(32).max(100);
const schemas = {
  create: z.object({ id: sessionId, userId: snowflake, username: z.string().min(1).max(100), avatar: z.string().max(100).nullable(), guildIds: z.array(snowflake).max(200), csrf: token }),
  lookup: z.object({ id: sessionId }),
  remove: z.object({ id: sessionId, everywhere: z.boolean().optional() }),
  guilds: z.object({ session: sessionId }),
  settings: z.object({ session: sessionId, guildId: snowflake }),
};

export class HttpError extends Error {
  constructor(readonly status: number) {
    super(String(status));
  }
}

/** A live session, or 401. Expired and idle sessions are deleted on the way. */
async function liveSession(id: string, now = new Date()) {
  const s = await DashboardSession.findById(id).lean();
  if (!s) throw new HttpError(401);
  if (s.expiresAt <= now || now.getTime() - s.lastSeenAt.getTime() > IDLE_MS) {
    await DashboardSession.deleteOne({ _id: id });
    throw new HttpError(401);
  }
  if (now.getTime() - s.lastSeenAt.getTime() > TOUCH_MS) await DashboardSession.updateOne({ _id: id }, { $set: { lastSeenAt: now } });
  return s;
}

export type Access = 'ok' | 'no-bot' | 'forbidden';

/** Whether this user may manage this server right now: the bot is in it, and Discord says they have Manage Server (owner and Administrator included). */
export async function access(client: Client, guildId: string, userId: string): Promise<{ result: Access; guild?: Guild }> {
  const guild = client.guilds.cache.get(guildId);
  if (!guild) return { result: 'no-bot' };
  try {
    const member = await guild.members.fetch({ user: userId, force: true });
    return { result: member.permissions.has(PermissionFlagsBits.ManageGuild) ? 'ok' : 'forbidden', guild };
  } catch (err) {
    if (err instanceof DiscordAPIError && (err.code === RESTJSONErrorCodes.UnknownMember || err.code === RESTJSONErrorCodes.UnknownUser)) return { result: 'forbidden', guild };
    throw err;
  }
}

/** The parts of a guild the view reads (a real Guild fits; tests pass a plain object). */
interface GuildFacts {
  id: string;
  name: string;
  icon: string | null;
  channels: { cache: { get(id: string): { name: string } | undefined } };
  roles: { cache: { get(id: string): { name: string; colors: { primaryColor: number } } | undefined } };
}

/** One server's settings as the dashboard shows them, with names for the channels and roles they mention. */
export function settingsView(guild: GuildFacts, s: Settings, auditLog: boolean | null) {
  const levels: NonNullable<Settings['levels']> = s.levels ?? {};
  const view = {
    gamblingEnabled: s.gamblingEnabled !== false,
    music: { voiceStatus: s.music?.voiceStatus !== false },
    tts: { enabled: s.tts?.enabled !== false, channelIds: [...(s.tts?.channelIds ?? [])], badWordFilter: !!s.tts?.badWordFilter },
    levels: {
      announce: levels.announce ?? 'same',
      channelId: levels.channelId ?? null,
      voiceXp: !!levels.voiceXp,
      weekendDoubleXp: !!levels.weekendDoubleXp,
      stackRewards: !!levels.stackRewards,
      rewards: (levels.rewards ?? []).map((r) => ({ level: r.level, roleId: r.roleId })),
      noXpChannelIds: [...(levels.noXpChannelIds ?? [])],
    },
    drops: { enabled: !!s.drops?.enabled, channelIds: [...(s.drops?.channelIds ?? [])], perHour: s.drops?.perHour ?? 2 },
    events: { channelId: s.events?.channelId ?? null },
    modLogChannelId: s.modLogChannelId ?? null,
    modLogCategories: (() => {
      const on = modLogCategories(s.modLogEvents);
      return MODLOG_KEYS.map((key) => ({ key, label: MODLOG_CATEGORIES[key].label, blurb: MODLOG_CATEGORIES[key].blurb, on: on[key] }));
    })(),
  };
  const channelIds = [...view.tts.channelIds, ...view.levels.noXpChannelIds, ...view.drops.channelIds, view.levels.channelId, view.events.channelId, view.modLogChannelId];
  const channels: Record<string, { name: string }> = {};
  for (const id of channelIds) {
    const c = id ? guild.channels.cache.get(id) : undefined;
    if (id && c) channels[id] = { name: c.name };
  }
  const roles: Record<string, { name: string; color: number }> = {};
  for (const r of view.levels.rewards) {
    const role = guild.roles.cache.get(r.roleId);
    if (role) roles[r.roleId] = { name: role.name, color: role.colors.primaryColor };
  }
  return {
    guild: { id: guild.id, name: guild.name, icon: guild.icon },
    canViewAuditLog: auditLog,
    settings: view,
    channels,
    roles,
    facts: { voiceXpPerMinute: chatXp.voicePerMinute, dropMinChatters: dropRules.minChatters },
  };
}

/** Answers one (already signature-checked) request: [status, JSON body]. Exported for the tests. */
export async function route(client: Client | null, path: string, body: unknown): Promise<[number, unknown?]> {
  switch (path) {
    case '/internal/sessions': {
      const s = schemas.create.parse(body);
      const now = new Date();
      await DashboardSession.create({ _id: s.id, userId: s.userId, username: s.username, avatar: s.avatar, guildIds: s.guildIds, csrf: s.csrf, lastSeenAt: now, expiresAt: new Date(now.getTime() + SESSION_DAYS * 86_400_000) });
      return [204];
    }
    case '/internal/sessions/lookup': {
      const s = await liveSession(schemas.lookup.parse(body).id);
      return [200, { userId: s.userId, username: s.username, avatar: s.avatar, csrf: s.csrf }];
    }
    case '/internal/sessions/delete': {
      const { id, everywhere } = schemas.remove.parse(body);
      const s = await DashboardSession.findById(id).lean();
      if (s) await (everywhere ? DashboardSession.deleteMany({ userId: s.userId }) : DashboardSession.deleteOne({ _id: id }));
      return [204];
    }
    case '/internal/guilds': {
      const s = await liveSession(schemas.guilds.parse(body).session);
      if (!client?.isReady()) throw new HttpError(503);
      const present = s.guildIds.filter((id) => client.guilds.cache.has(id));
      const checked = await Promise.all(present.map((id) => access(client, id, s.userId).catch(() => ({ result: 'forbidden' as Access, guild: undefined }))));
      const servers = checked.filter((c) => c.result === 'ok' && c.guild).map((c) => ({ id: c.guild!.id, name: c.guild!.name, icon: c.guild!.icon }));
      servers.sort((a, b) => a.name.localeCompare(b.name));
      return [200, { servers }];
    }
    case '/internal/guilds/settings': {
      const { session, guildId } = schemas.settings.parse(body);
      const s = await liveSession(session);
      if (!client?.isReady()) throw new HttpError(503);
      const { result, guild } = await access(client, guildId, s.userId);
      if (result === 'no-bot') throw new HttpError(404);
      if (result === 'forbidden' || !guild) throw new HttpError(403);
      // Read without creating: a server that never opened /settings just has the defaults
      const saved = (await GuildSettings.findById(guildId).lean()) ?? new GuildSettings({ _id: guildId }).toObject();
      return [200, settingsView(guild, saved, canViewAuditLog(guild))];
    }
    default:
      throw new HttpError(404);
  }
}

let server: Server | null = null;

/** Starts the API when DASHBOARD_API_SECRET is set (at least 32 characters; env.ts checks). */
export function startDashboardApi(getClient: () => Client | null): void {
  const secret = env.DASHBOARD_API_SECRET;
  if (!secret || server) return;
  // A backstop: the website rate-limits per user and per IP before calling
  const limiter = new RateLimiter(600);
  server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const path = req.url ?? '/';
    if (req.method !== 'POST') return void res.writeHead(405).end();
    if (!limiter.allow('all')) return void res.writeHead(429).end();
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        res.writeHead(413).end();
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      if (res.headersSent) return;
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!signedRequest(secret, req.headers, 'POST', path, raw)) return void res.writeHead(401).end();
      let body: unknown;
      try {
        body = JSON.parse(raw);
      } catch {
        return void res.writeHead(400).end();
      }
      route(getClient(), path, body)
        .then(([status, payload]) => {
          if (payload === undefined) return void res.writeHead(status).end();
          res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(payload));
        })
        .catch((err) => {
          if (err instanceof HttpError) return void res.writeHead(err.status).end();
          if (err instanceof z.ZodError) return void res.writeHead(400).end();
          if ((err as { code?: number }).code === 11000) return void res.writeHead(409).end(); // a session id collision: practically impossible
          logError('dashboard-api', err);
          res.writeHead(500).end();
        });
    });
  });
  server.listen(env.DASHBOARD_API_PORT, env.DASHBOARD_API_HOST, () => logInfo('dashboard', `private API on ${env.DASHBOARD_API_HOST}:${env.DASHBOARD_API_PORT}`));
}

export function stopDashboardApi(): void {
  server?.close();
  server = null;
}
