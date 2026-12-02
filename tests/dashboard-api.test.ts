import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/logger', () => ({ logError: vi.fn(), logInfo: vi.fn(), logNotice: vi.fn() }));

import { createHash } from 'node:crypto';
import { DiscordAPIError, type Client } from 'discord.js';
import { useTestDatabase } from './helpers/db';
import { DashboardSession } from '../src/models/DashboardSession';
import { GuildSettings } from '../src/models/GuildSettings';
import { HttpError, route, settingsView, signature, signedRequest } from '../src/services/dashboardApi';

const SECRET = 'x'.repeat(40);
const USER = '460509056487129090';
const GUILD = '111111111111111111';
const OTHER = '222222222222222222';
const NO_BOT = '333333333333333333';
const sid = (t: string) => createHash('sha256').update(t).digest('hex');
const CSRF = 'c'.repeat(43);

describe('request signatures', () => {
  const now = 1_800_000_000_000;
  const headers = (ts: number, body: string, secret = SECRET, path = '/internal/guilds') => ({
    'x-octbot-timestamp': String(ts),
    'x-octbot-signature': signature(secret, String(ts), 'POST', path, body),
  });

  it('accepts a fresh request signed with our secret', () => {
    expect(signedRequest(SECRET, headers(now, '{}'), 'POST', '/internal/guilds', '{}', now)).toBe(true);
  });

  it('rejects a wrong secret, a changed body or path, a stale or future timestamp, and missing headers', () => {
    expect(signedRequest(SECRET, headers(now, '{}', 'y'.repeat(40)), 'POST', '/internal/guilds', '{}', now)).toBe(false);
    expect(signedRequest(SECRET, headers(now, '{}'), 'POST', '/internal/guilds', '{"a":1}', now)).toBe(false);
    expect(signedRequest(SECRET, headers(now, '{}'), 'POST', '/internal/guilds/settings', '{}', now)).toBe(false);
    expect(signedRequest(SECRET, headers(now - 61_000, '{}'), 'POST', '/internal/guilds', '{}', now)).toBe(false);
    expect(signedRequest(SECRET, headers(now + 61_000, '{}'), 'POST', '/internal/guilds', '{}', now)).toBe(false);
    expect(signedRequest(SECRET, {}, 'POST', '/internal/guilds', '{}', now)).toBe(false);
    expect(signedRequest(SECRET, { 'x-octbot-timestamp': String(now), 'x-octbot-signature': 'abc' }, 'POST', '/internal/guilds', '{}', now)).toBe(false);
  });
});

/** A stand-in client: GUILD (user has Manage Server), OTHER (user doesn't), NO_BOT isn't in the cache. */
function fakeClient(opts: { ready?: boolean; manage?: Record<string, boolean | 'not-member'> } = {}): Client {
  const manage = opts.manage ?? { [GUILD]: true, [OTHER]: false };
  const guild = (id: string, name: string) => ({
    id,
    name,
    icon: null,
    channels: { cache: new Map([['555555555555555555', { name: 'level-ups' }]]) },
    roles: { cache: new Map([['666666666666666666', { name: 'Regular', colors: { primaryColor: 0x6066ae } }]]) },
    members: {
      me: { permissions: { has: () => true } },
      fetch: vi.fn(async ({ force }: { force: boolean }) => {
        expect(force).toBe(true); // always asks Discord, never a cached member
        if (manage[id] === 'not-member') throw Object.assign(Object.create(DiscordAPIError.prototype), { code: 10007 });
        return { permissions: { has: () => manage[id] === true } };
      }),
    },
  });
  const guilds = new Map([[GUILD, guild(GUILD, 'Octopolis')], [OTHER, guild(OTHER, 'Elsewhere')]]);
  return { isReady: () => opts.ready ?? true, guilds: { cache: guilds } } as unknown as Client;
}

async function signIn(token = 't'.repeat(43), guildIds = [GUILD, OTHER, NO_BOT]) {
  await route(null, '/internal/sessions', { id: sid(token), userId: USER, username: 'oct', avatar: null, guildIds, csrf: CSRF });
  return sid(token);
}

const status = async (p: Promise<unknown>) => p.then(() => 200, (e) => (e instanceof HttpError ? e.status : e?.name));

describe('dashboard API', () => {
  useTestDatabase();

  it('creates a session and looks it up; stores only the hash', async () => {
    const id = await signIn();
    expect(await route(null, '/internal/sessions/lookup', { id })).toEqual([200, { userId: USER, username: 'oct', avatar: null, csrf: CSRF }]);
    const doc = await DashboardSession.findById(id).lean();
    expect(doc?.expiresAt.getTime()).toBeGreaterThan(Date.now() + 6.9 * 86_400_000);
    expect(JSON.stringify(doc)).not.toContain('t'.repeat(43));
  });

  it('an unknown, expired or idle session is 401, and expired ones are deleted', async () => {
    expect(await status(route(null, '/internal/sessions/lookup', { id: sid('nope'.repeat(10)) }))).toBe(401);
    const idle = await signIn('i'.repeat(43));
    await DashboardSession.updateOne({ _id: idle }, { $set: { lastSeenAt: new Date(Date.now() - 25 * 3_600_000) } });
    expect(await status(route(null, '/internal/sessions/lookup', { id: idle }))).toBe(401);
    expect(await DashboardSession.countDocuments({ _id: idle })).toBe(0);
    const old = await signIn('o'.repeat(43));
    await DashboardSession.updateOne({ _id: old }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await status(route(null, '/internal/sessions/lookup', { id: old }))).toBe(401);
  });

  it('log out ends one session; "everywhere" ends all of that user\'s', async () => {
    const a = await signIn('a'.repeat(43));
    const b = await signIn('b'.repeat(43));
    await route(null, '/internal/sessions/delete', { id: a });
    expect(await DashboardSession.countDocuments({ userId: USER })).toBe(1);
    await signIn('c'.repeat(43));
    await route(null, '/internal/sessions/delete', { id: b, everywhere: true });
    expect(await DashboardSession.countDocuments({ userId: USER })).toBe(0);
  });

  it('the picker lists only servers with the bot where Manage Server checks out live', async () => {
    const id = await signIn();
    const [code, body] = await route(fakeClient(), '/internal/guilds', { session: id });
    expect(code).toBe(200);
    expect(body).toEqual({ servers: [{ id: GUILD, name: 'Octopolis', icon: null }] });
  });

  it('settings: 200 with Manage Server, 403 without it or when not a member, 404 without the bot, 503 while starting', async () => {
    const id = await signIn();
    await GuildSettings.create({ _id: GUILD, gamblingEnabled: false, levels: { announce: 'channel', channelId: '555555555555555555', rewards: [{ level: 5, roleId: '666666666666666666' }] } });
    const [code, view] = (await route(fakeClient(), '/internal/guilds/settings', { session: id, guildId: GUILD })) as [number, ReturnType<typeof settingsView>];
    expect(code).toBe(200);
    expect(view.settings.gamblingEnabled).toBe(false);
    expect(view.channels['555555555555555555']).toEqual({ name: 'level-ups' });
    expect(view.roles['666666666666666666']).toEqual({ name: 'Regular', color: 0x6066ae });

    expect(await status(route(fakeClient(), '/internal/guilds/settings', { session: id, guildId: OTHER }))).toBe(403);
    expect(await status(route(fakeClient({ manage: { [GUILD]: 'not-member' } }), '/internal/guilds/settings', { session: id, guildId: GUILD }))).toBe(403);
    expect(await status(route(fakeClient(), '/internal/guilds/settings', { session: id, guildId: NO_BOT }))).toBe(404);
    expect(await status(route(fakeClient({ ready: false }), '/internal/guilds/settings', { session: id, guildId: GUILD }))).toBe(503);
  });

  it('losing Manage Server mid-session takes effect on the next request', async () => {
    const id = await signIn();
    expect((await route(fakeClient(), '/internal/guilds/settings', { session: id, guildId: GUILD }))[0]).toBe(200);
    expect(await status(route(fakeClient({ manage: { [GUILD]: false } }), '/internal/guilds/settings', { session: id, guildId: GUILD }))).toBe(403);
  });

  it('a server that never opened /settings shows the defaults and nothing is written', async () => {
    const id = await signIn();
    const [, view] = (await route(fakeClient(), '/internal/guilds/settings', { session: id, guildId: GUILD })) as [number, ReturnType<typeof settingsView>];
    expect(view.settings.gamblingEnabled).toBe(true);
    expect(view.settings.levels.announce).toBe('same');
    expect(view.settings.modLogCategories.every((c) => c.on)).toBe(true);
    expect(await GuildSettings.countDocuments({ _id: GUILD })).toBe(0);
  });

  it('bad input is rejected, and unknown paths are 404', async () => {
    expect(await status(route(null, '/internal/sessions', { id: 'short', userId: USER }))).toBe('ZodError');
    expect(await status(route(null, '/internal/guilds/settings', { session: sid('x'), guildId: 'not-a-snowflake' }))).toBe('ZodError');
    expect(await status(route(null, '/internal/nope', {}))).toBe(404);
  });
});
