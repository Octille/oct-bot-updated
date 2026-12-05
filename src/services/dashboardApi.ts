import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { ChannelType, DiscordAPIError, PermissionFlagsBits, RESTJSONErrorCodes, type Client, type Guild, type GuildMember } from 'discord.js';
import { z } from 'zod';
import { env } from '../config/env';
import { dropRules } from '../content/events';
import { chatXp } from '../content/levels';
import { ANNOUNCE_NAMES, TTS_SPEEDS, ttsRules } from '../content/tts';
import { messageContentAvailable } from '../tts/mode';
import { builtInVoice, findVoice, offeredVoices, usable, voiceLabel } from '../content/ttsVoices';
import { previewAudio } from '../tts/engine';
import { UserError } from '../lib/errors';
import { logError, logInfo } from '../lib/logger';
import { DashboardSession } from '../models/DashboardSession';
import { GuildSettings } from '../models/GuildSettings';
import { SettingsAudit } from '../models/SettingsAudit';
import { MAX_DROP_CHANNELS, MAX_NO_XP_CHANNELS, MAX_REWARD_ROLES, MAX_SERVER_LEVEL, type Settings } from '../ui/settings';
import { lyricsEnabled, findLyrics } from '../music/lyrics';
import { songOfTrack } from '../music/lyricsView';
import { playingTrack } from '../music/lyricsLookup';
import type { Track } from 'lavalink-client';
import { MusicForbidden, musicAction, musicQueuePage, musicActionSchema, musicSearch, musicState, nowPlayingSummary } from '../music/web';
import { blockedRewards, setupChecks, setupCounts } from './setupChecks';
import { CHANGE_LABELS, SettingsConflict, applyChange, changeSchema, describe, postingWarning, pronunciationChange } from './guildSettings';
import { rewardBlocker } from './roles';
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
 * - Changes (phase 3) go through services/guildSettings.ts like /settings: same checks, one change per
 *   request, refused with 409 when the settings moved on since the page loaded them (settingsRev).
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
  create: z.object({
    id: sessionId, userId: snowflake, username: z.string().min(1).max(100), handle: z.string().max(40).optional(), avatar: z.string().max(100).nullable(), guildIds: z.array(snowflake).max(200), csrf: token,
    /** Since the music page: the managed servers' names, and every server the user is in (only those shared with OctBot are kept). */
    managed: z.array(z.object({ id: snowflake, name: z.string().max(100), icon: z.string().max(100).nullable() })).max(200).optional(),
    memberGuildIds: z.array(snowflake).max(200).optional(),
  }),
  lookup: z.object({ id: sessionId }),
  remove: z.object({ id: sessionId, everywhere: z.boolean().optional() }),
  guilds: z.object({ session: sessionId }),
  settings: z.object({ session: sessionId, guildId: snowflake }),
  change: z.object({ session: sessionId, guildId: snowflake, rev: z.number().int().min(0), change: changeSchema }),
  musicState: z.object({ session: sessionId, guildId: snowflake }),
  musicAction: z.object({ session: sessionId, guildId: snowflake, action: musicActionSchema }),
  musicSearch: z.object({ session: sessionId, guildId: snowflake, q: z.string().max(200) }),
  musicLyrics: z.object({ session: sessionId, guildId: snowflake }),
  musicQueue: z.object({ session: sessionId, guildId: snowflake, offset: z.number().int().min(0).max(10_000), limit: z.number().int().min(1).max(100) }),
  ttsPreview: z.object({ session: sessionId, voice: z.string().max(40), speed: z.enum(TTS_SPEEDS).optional() }),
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
export async function access(client: Client, guildId: string, userId: string): Promise<{ result: Access; guild?: Guild; member?: GuildMember }> {
  const guild = client.guilds.cache.get(guildId);
  if (!guild) return { result: 'no-bot' };
  try {
    const member = await guild.members.fetch({ user: userId, force: true });
    return { result: member.permissions.has(PermissionFlagsBits.ManageGuild) ? 'ok' : 'forbidden', guild, member };
  } catch (err) {
    if (err instanceof DiscordAPIError && (err.code === RESTJSONErrorCodes.UnknownMember || err.code === RESTJSONErrorCodes.UnknownUser)) return { result: 'forbidden', guild };
    throw err;
  }
}

/** Membership for the music page: fetched from Discord, at most once a minute per person and server while polling. */
const memberCache = new Map<string, { at: number; member: GuildMember | null }>();
const MEMBER_TTL = 60_000;

export async function memberAccess(client: Client, guildId: string, userId: string, fresh: boolean): Promise<{ result: 'ok' | 'no-bot' | 'not-member'; guild?: Guild; member?: GuildMember }> {
  const guild = client.guilds.cache.get(guildId);
  if (!guild) return { result: 'no-bot' };
  const key = `${guildId}:${userId}`;
  const hit = memberCache.get(key);
  let member: GuildMember | null;
  if (!fresh && hit && Date.now() - hit.at < MEMBER_TTL) {
    member = hit.member;
  } else {
    try {
      member = await guild.members.fetch({ user: userId, force: true });
    } catch (err) {
      if (!(err instanceof DiscordAPIError && (err.code === RESTJSONErrorCodes.UnknownMember || err.code === RESTJSONErrorCodes.UnknownUser))) throw err;
      member = null;
    }
    memberCache.set(key, { at: Date.now(), member });
    if (memberCache.size > 5000) memberCache.clear();
  }
  return member ? { result: 'ok', guild, member } : { result: 'not-member', guild };
}

/**
 * The dashboard's lyrics for what's playing: { trackId, synced, plain, instrumental, source }.
 * trackId is null when nothing plays; synced/plain are null when no confident match.
 */
export async function lyricsView(track: Track | null) {
  const empty = { trackId: null as string | null, synced: null, plain: null, instrumental: false, source: 'LRCLIB' as const };
  if (!track) return empty;
  const trackId = track.info.identifier ?? track.encoded ?? null;
  const r = await findLyrics(songOfTrack(track));
  if (r.kind !== 'found') return { ...empty, trackId, ...(r.kind === 'error' ? { error: 'unavailable' as const } : {}) };
  const { synced, plain, instrumental } = r.lyrics;
  return { trackId, synced, plain, instrumental, source: 'LRCLIB' as const };
}

/** Per-user limits on top of the website's (music pages poll every few seconds). */
const userLimits = { state: new RateLimiter(90), action: new RateLimiter(40), search: new RateLimiter(40), lyrics: new RateLimiter(40), queue: new RateLimiter(60), preview: new RateLimiter(20) };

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
    economyHints: s.economyHints !== false,
    music: { voiceStatus: s.music?.voiceStatus !== false, autoplay: !!s.music?.autoplay, voteSkip: !!s.music?.voteSkip },
    tts: {
      enabled: s.tts?.enabled !== false, channelIds: [...(s.tts?.channelIds ?? [])], badWordFilter: !!s.tts?.badWordFilter, defaultVoice: findVoice(s.tts?.defaultVoice)?.key ?? null,
      allowedRoleIds: [...(s.tts?.allowedRoleIds ?? [])], announceNames: s.tts?.announceNames ?? 'change', ignorePrefixes: [...(s.tts?.ignorePrefixes ?? [])],
      maxChars: s.tts?.maxChars ?? ttsRules.maxChars, speed: s.tts?.speed ?? 'normal', maxQueue: s.tts?.maxQueue ?? ttsRules.maxQueue,
      // This server's own list (built-ins aren't included); change with tts.pronunciations.set / .remove
      pronunciations: (s.tts?.pronunciations ?? []).flatMap((p) => (p.word && p.as ? [{ word: p.word, as: p.as }] : [])),
    },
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

/** Discord markdown and mentions as plain text for the web: <#id> → #name, <@&id> → @name, ** and ` dropped. */
export function plain(guild: Pick<Guild, 'channels' | 'roles'>, text: string): string {
  return text
    .replace(/<#(\d+)>/g, (_, id: string) => `#${guild.channels.cache.get(id)?.name ?? 'deleted-channel'}`)
    .replace(/<@&(\d+)>/g, (_, id: string) => `@${guild.roles.cache.get(id)?.name ?? 'deleted-role'}`)
    .replace(/\*\*|`/g, '');
}

const CHANNEL_KIND: Partial<Record<ChannelType, string>> = {
  [ChannelType.GuildText]: 'text', [ChannelType.GuildAnnouncement]: 'announcement', [ChannelType.GuildVoice]: 'voice',
  [ChannelType.GuildStageVoice]: 'stage', [ChannelType.GuildCategory]: 'category', [ChannelType.GuildForum]: 'forum',
};

/** The settings plus what the edit forms need: the rev, the channels and roles to pick from (with why a role can't be used), the limits and the recent changes. */
async function fullView(guild: Guild, member: GuildMember) {
  // Read without creating: a server that never opened /settings just has the defaults
  const saved = (await GuildSettings.findById(guild.id).lean()) ?? new GuildSettings({ _id: guild.id }).toObject();
  const channels = [...guild.channels.cache.values()]
    .filter((c) => CHANNEL_KIND[c.type])
    .sort((a, b) => ('rawPosition' in a ? a.rawPosition : 0) - ('rawPosition' in b ? b.rawPosition : 0))
    .map((c) => ({ id: c.id, name: c.name, kind: CHANNEL_KIND[c.type]!, canPost: !postingWarning(guild, [c.id]) }));
  const me = guild.members.me;
  const roles = [...guild.roles.cache.values()]
    .filter((r) => r.id !== guild.id && !r.managed)
    .sort((a, b) => b.position - a.position)
    .map((r) => ({ id: r.id, name: r.name, color: r.colors.primaryColor, blocked: me ? rewardBlocker(r, guild, me, member) : 'OctBot isn\'t ready yet.' }));
  const recent = await SettingsAudit.find({ guildId: guild.id }).sort({ at: -1 }).limit(50).lean();
  const view = settingsView(guild, saved, canViewAuditLog(guild));
  // Saved rewards OctBot won't hand out (e.g. a role with Administrator): flagged on their row
  const blocked = blockedRewards(guild, view.settings.levels.rewards);
  return {
    ...view,
    // 'live' when automatic reading of chat works (Discord approved Message Content); else /tts say only
    features: { tts: messageContentAvailable() ? 'live' : 'soon' },
    settings: { ...view.settings, levels: { ...view.settings.levels, rewards: view.settings.levels.rewards.map((r) => ({ ...r, blocked: blocked.get(r.roleId) ?? null })) } },
    checklist: setupChecks(guild, saved),
    settingsRev: saved.settingsRev ?? 0,
    options: {
      channels,
      roles: roles.map((r) => ({ ...r, blocked: r.blocked ? plain(guild, r.blocked) : null })),
      // The voices for the TTS default-voice picker (change key tts.defaultVoice; null = the built-in default)
      ttsVoices: offeredVoices().map((v) => ({ key: v.key, label: voiceLabel(v), group: v.group, language: v.language })),
      ttsBuiltInVoice: voiceLabel(builtInVoice()),
      limits: {
        maxRewardRoles: MAX_REWARD_ROLES, maxServerLevel: MAX_SERVER_LEVEL, maxNoXpChannels: MAX_NO_XP_CHANNELS, maxDropChannels: MAX_DROP_CHANNELS, maxDropsPerHour: dropRules.maxPerHour, maxTtsChannels: ttsRules.maxChannels,
        maxPronunciations: ttsRules.maxPronunciations, maxTtsRoles: ttsRules.maxRoles, maxTtsPrefixes: ttsRules.maxPrefixes, ttsPrefixChars: ttsRules.prefixChars,
        ttsMaxChars: { min: ttsRules.minMaxChars, max: ttsRules.maxMaxChars }, ttsMaxQueue: { min: 1, max: ttsRules.maxQueueLimit },
      },
      ttsSpeeds: TTS_SPEEDS,
      ttsAnnounceNames: ANNOUNCE_NAMES,
    },
    recent: recent.map((a) => ({
      at: a.at.toISOString(),
      userName: a.userName,
      source: a.source,
      text: capitalize(pronunciationChange(a.key, a.before, a.after))
        ?? `${CHANGE_LABELS[a.key as keyof typeof CHANGE_LABELS] ?? a.key}${a.level !== null && a.level !== undefined ? ` (level ${a.level})` : ''}: ${plain(guild, describe(a.key, a.before))} → ${plain(guild, describe(a.key, a.after))}`,
    })),
  };
}

const capitalize = (s: string | null) => (s ? s[0]!.toUpperCase() + s.slice(1) : null);

/** Answers one (already signature-checked) request: [status, JSON body]. Exported for the tests. */
export async function route(client: Client | null, path: string, body: unknown): Promise<[number, unknown?]> {
  switch (path) {
    case '/internal/sessions': {
      const s = schemas.create.parse(body);
      const now = new Date();
      // Only the servers OctBot is also in are kept (for music); the rest of the user's list isn't
      const sharedIds = client?.isReady() ? (s.memberGuildIds ?? []).filter((id) => client.guilds.cache.has(id) && !s.guildIds.includes(id)) : [];
      await DashboardSession.create({ _id: s.id, userId: s.userId, username: s.username, handle: s.handle ?? null, avatar: s.avatar, guildIds: s.guildIds, managed: s.managed ?? [], sharedIds, csrf: s.csrf, lastSeenAt: now, expiresAt: new Date(now.getTime() + SESSION_DAYS * 86_400_000) });
      return [204];
    }
    case '/internal/sessions/lookup': {
      const s = await liveSession(schemas.lookup.parse(body).id);
      return [200, { userId: s.userId, username: s.username, handle: s.handle ?? null, avatar: s.avatar, csrf: s.csrf }];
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
      // Each card's status line: what's playing, else the setup checklist's counts
      const docs = new Map((await GuildSettings.find({ _id: { $in: servers.map((x) => x.id) } }).lean()).map((d) => [d._id, d]));
      for (const srv of servers as { id: string; status?: unknown }[]) {
        const g = client.guilds.cache.get(srv.id)!;
        const playing = nowPlayingSummary(g);
        // Always the checklist's counts and items; plus what's playing when music is on (the website picks the line)
        srv.status = { ...setupCounts(setupChecks(g, docs.get(srv.id) ?? new GuildSettings({ _id: srv.id }).toObject())), ...(playing ? { playing } : {}) };
      }
      servers.sort((a, b) => a.name.localeCompare(b.name));
      const manageIds = new Set(servers.map((x) => x.id));
      // Servers you're in with OctBot but can't manage: the music page only (membership is checked when it opens)
      const musicOnly = [...s.sharedIds, ...present.filter((id) => !manageIds.has(id))]
        .filter((id, i, all) => all.indexOf(id) === i && client.guilds.cache.has(id))
        .map((id) => client.guilds.cache.get(id)!)
        .map((g) => {
          const playing = nowPlayingSummary(g);
          return { id: g.id, name: g.name, icon: g.icon, ...(playing ? { status: { playing } } : {}) };
        })
        .sort((a, b) => a.name.localeCompare(b.name));
      // Servers you manage that don't have OctBot: invite cards (names from your login)
      const addable = (s.managed ?? []).filter((g) => !client.guilds.cache.has(g.id)).map((g) => ({ id: g.id, name: g.name, icon: g.icon ?? null }));
      // A session from before the website sent server names (or the music list): the picker asks to sign in again
      const staleLogin = !(s.managed ?? []).length && s.guildIds.some((id) => !client.guilds.cache.has(id));
      return [200, { servers, musicOnly, addable, staleLogin }];
    }
    case '/internal/guilds/settings': {
      const { session, guildId } = schemas.settings.parse(body);
      const s = await liveSession(session);
      if (!client?.isReady()) throw new HttpError(503);
      const { result, guild, member } = await access(client, guildId, s.userId);
      if (result === 'no-bot') throw new HttpError(404);
      if (result === 'forbidden' || !guild || !member) throw new HttpError(403);
      return [200, await fullView(guild, member!)];
    }
    case '/internal/guilds/settings/change': {
      const { session, guildId, rev, change } = schemas.change.parse(body);
      const s = await liveSession(session);
      if (!client?.isReady()) throw new HttpError(503);
      const { result, guild, member } = await access(client, guildId, s.userId);
      if (result === 'no-bot') throw new HttpError(404);
      if (result === 'forbidden' || !guild || !member) throw new HttpError(403);
      try {
        const done = await applyChange(guild, member, change, { source: 'web', expectedRev: rev });
        return [200, { message: plain(guild, done.message), warning: done.warning ? plain(guild, done.warning) : null, view: await fullView(guild, member) }];
      } catch (err) {
        if (err instanceof UserError) return [400, { error: plain(guild, err.message) }];
        if (err instanceof SettingsConflict) return [409, { error: 'Someone changed these settings meanwhile. Here they are now: check and save again.', view: await fullView(guild, member) }];
        throw err;
      }
    }
    case '/internal/music/state':
    case '/internal/music/search':
    case '/internal/music/action': {
      const isAction = path === '/internal/music/action';
      const isSearch = path === '/internal/music/search';
      const body2 = (isAction ? schemas.musicAction : isSearch ? schemas.musicSearch : schemas.musicState).parse(body) as { session: string; guildId: string; action?: z.infer<typeof musicActionSchema>; q?: string };
      const s = await liveSession(body2.session);
      if (!(isAction ? userLimits.action : isSearch ? userLimits.search : userLimits.state).allow(s.userId)) throw new HttpError(429);
      if (!client?.isReady()) throw new HttpError(503);
      // Anyone in the server can see the music; controlling it is the player buttons' rule (music/web.ts)
      const { result, guild, member } = await memberAccess(client, body2.guildId, s.userId, isAction);
      if (result === 'no-bot') throw new HttpError(404);
      if (result === 'not-member' || !guild || !member) throw new HttpError(403);
      if (isSearch) return [200, { results: await musicSearch(body2.q ?? '') }];
      if (!isAction) return [200, musicState(client, guild, member)];
      try {
        const line = await musicAction(client, guild, member, member.user, body2.action!);
        return [200, { line, state: musicState(client, guild, member) }];
      } catch (err) {
        if (err instanceof MusicForbidden) return [403, { error: err.message, state: musicState(client, guild, member) }];
        if (err instanceof UserError) return [400, { error: plain(guild, err.message), state: musicState(client, guild, member) }];
        throw err;
      }
    }
    case '/internal/music/queue': {
      // The queue past the first 100 (musicState.queue), a page at a time: the music page's rules
      const b = schemas.musicQueue.parse(body);
      const s = await liveSession(b.session);
      if (!userLimits.queue.allow(s.userId)) throw new HttpError(429);
      if (!client?.isReady()) throw new HttpError(503);
      const { result, guild } = await memberAccess(client, b.guildId, s.userId, false);
      if (result === 'no-bot') throw new HttpError(404);
      if (result === 'not-member' || !guild) throw new HttpError(403);
      return [200, musicQueuePage(client, guild, b.offset, b.limit)];
    }
    case '/internal/music/lyrics': {
      // Same rules as the music page: anyone in the server; refetched when trackId changes
      if (!lyricsEnabled()) throw new HttpError(404);
      const b = schemas.musicLyrics.parse(body);
      const s = await liveSession(b.session);
      if (!userLimits.lyrics.allow(s.userId)) throw new HttpError(429);
      if (!client?.isReady()) throw new HttpError(503);
      const { result } = await memberAccess(client, b.guildId, s.userId, false);
      if (result === 'no-bot') throw new HttpError(404);
      if (result === 'not-member') throw new HttpError(403);
      return [200, await lyricsView(playingTrack(b.guildId))];
    }
    case '/internal/tts/preview': {
      // A voice's short sample (our own sentence, never user text) as WAV, for the dashboard's voice picker
      const b = schemas.ttsPreview.parse(body);
      const s = await liveSession(b.session);
      if (!userLimits.preview.allow(s.userId)) throw new HttpError(429);
      const voice = usable(findVoice(b.voice));
      if (!voice) throw new HttpError(404);
      const wav = await previewAudio(voice, b.speed ?? 'normal');
      if (!wav) throw new HttpError(503);
      return [200, wav];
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
  const limiter = new RateLimiter(3000);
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
          if (Buffer.isBuffer(payload)) return void res.writeHead(status, { 'content-type': 'audio/wav', 'content-length': payload.length }).end(payload);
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
