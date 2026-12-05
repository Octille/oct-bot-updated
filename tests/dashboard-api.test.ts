import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/logger', () => ({ logError: vi.fn(), logInfo: vi.fn(), logNotice: vi.fn() }));
// Voice previews: a fake sample per voice (the engine isn't running in tests)
const previews = vi.hoisted(() => ({ calls: [] as string[] }));
vi.mock('../src/tts/engine', async (orig) => ({
  ...(await orig<typeof import('../src/tts/engine')>()),
  previewAudio: vi.fn(async (voice: { key: string }, speed: string) => (previews.calls.push(`${voice.key}|${speed}`), Buffer.from(`RIFF ${voice.key}`))),
}));

import { createHash } from 'node:crypto';
import { ChannelType, DiscordAPIError, PermissionFlagsBits, PermissionsBitField, type Client } from 'discord.js';
import { useTestDatabase } from './helpers/db';
import { DashboardSession } from '../src/models/DashboardSession';
import { GuildSettings } from '../src/models/GuildSettings';
import { SettingsAudit } from '../src/models/SettingsAudit';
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
const posted: unknown[] = [];
function fakeClient(opts: { ready?: boolean; manage?: Record<string, boolean | 'not-member'> } = {}): Client {
  const manage = opts.manage ?? { [GUILD]: true, [OTHER]: false };
  const perms = (...p: bigint[]) => new PermissionsBitField(p);
  const canPost = perms(PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks);
  const client = {
    isReady: () => opts.ready ?? true,
    guilds: { cache: new Map() },
    channels: { fetch: async () => ({ isSendable: () => true, send: async (m: unknown) => void posted.push(m) }) },
  };
  const guild = (id: string, name: string) => ({
    id,
    name,
    icon: null,
    ownerId: 'owner',
    client,
    channels: { cache: new Map([['555555555555555555', { id: '555555555555555555', name: 'level-ups', type: ChannelType.GuildText, rawPosition: 1, permissionsFor: () => canPost }]]) },
    roles: { cache: new Map([
      [id, { id, name: '@everyone', position: 0, managed: false, permissions: perms(), colors: { primaryColor: 0 } }],
      ['666666666666666666', { id: '666666666666666666', name: 'Regular', position: 1, managed: false, permissions: perms(), colors: { primaryColor: 0x6066ae } }],
      ['777777777777777777', { id: '777777777777777777', name: 'Staff', position: 9, managed: false, permissions: perms(), colors: { primaryColor: 0 } }],
    ]) },
    members: {
      me: { id: 'bot', permissions: perms(PermissionFlagsBits.ManageRoles, PermissionFlagsBits.ViewAuditLog), roles: { highest: { position: 5 } } },
      fetch: vi.fn(async ({ force }: { force: boolean }) => {
        expect(force).toBe(true); // always asks Discord, never a cached member
        if (manage[id] === 'not-member') throw Object.assign(Object.create(DiscordAPIError.prototype), { code: 10007 });
        return { id: USER, displayName: 'oct', permissions: { has: () => manage[id] === true }, roles: { highest: { position: 3 } } };
      }),
    },
  });
  client.guilds.cache.set(GUILD, guild(GUILD, 'Octopolis'));
  client.guilds.cache.set(OTHER, guild(OTHER, 'Elsewhere'));
  return client as unknown as Client;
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
    expect(await route(null, '/internal/sessions/lookup', { id })).toEqual([200, { userId: USER, username: 'oct', handle: null, avatar: null, csrf: CSRF }]);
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
    expect(body).toEqual({
      // The status line: nothing playing, so the setup checklist's counts (nothing set up yet)
      servers: [{ id: GUILD, name: 'Octopolis', icon: null, status: { problems: 0, toSetUp: 4, problemIds: [], todoIds: ['modlog', 'rewards', 'drops', 'events'] } }],
      // OctBot is in OTHER but the user can't manage it there: the music page only
      musicOnly: [{ id: OTHER, name: 'Elsewhere', icon: null }],
      addable: [],
      // This session never had names (made before the website sent them) and a managed server lacks OctBot
      staleLogin: true,
    });
  });

  it('settings: TTS reading settings, pronunciations, limits and the auto-reading flag', async () => {
    const id = await signIn();
    await GuildSettings.create({ _id: GUILD, tts: { allowedRoleIds: ['666666666666666666'], announceNames: 'always', ignorePrefixes: ['~'], maxChars: 200, speed: 'slow', maxQueue: 3, pronunciations: [{ word: 'zylo', as: 'zy low' }] } });
    const [, view] = (await route(fakeClient(), '/internal/guilds/settings', { session: id, guildId: GUILD })) as [number, Record<string, any>];
    expect(view.features).toEqual({ tts: 'soon' });
    expect(view.settings.tts).toMatchObject({ allowedRoleIds: ['666666666666666666'], announceNames: 'always', ignorePrefixes: ['~'], maxChars: 200, speed: 'slow', maxQueue: 3, pronunciations: [{ word: 'zylo', as: 'zy low' }] });
    expect(view.options.limits).toMatchObject({ maxPronunciations: 100, maxTtsRoles: 5, maxTtsPrefixes: 5, ttsMaxChars: { min: 100, max: 500 }, ttsMaxQueue: { min: 1, max: 20 } });
    expect(view.options.ttsSpeeds).toEqual(['slow', 'normal', 'fast']);
  });

  it('TTS voice preview: audio for a voice that can be used, 404 otherwise, 401 signed out, rate-limited', async () => {
    const id = await signIn();
    const [code, wav] = (await route(fakeClient(), '/internal/tts/preview', { session: id, voice: 'retro', speed: 'slow' })) as [number, Buffer];
    expect(code).toBe(200);
    expect(Buffer.isBuffer(wav) && wav.toString()).toBe('RIFF retro');
    expect(previews.calls.at(-1)).toBe('retro|slow');
    // Unknown voices, and standard voices while they're off, aren't previewed
    expect(await status(route(fakeClient(), '/internal/tts/preview', { session: id, voice: 'nobody' }))).toBe(404);
    expect(await status(route(fakeClient(), '/internal/tts/preview', { session: id, voice: 'gt-en-us' }))).toBe(404);
    expect(await status(route(fakeClient(), '/internal/tts/preview', { session: 'f'.repeat(64), voice: 'retro' }))).toBe(401);
    let limited = false;
    for (let i = 0; i < 25 && !limited; i++) limited = (await status(route(fakeClient(), '/internal/tts/preview', { session: id, voice: 'robot' }))) === 429;
    expect(limited).toBe(true);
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

  it('change: saves through the same rules as /settings, records it, and returns the new view', async () => {
    const id = await signIn();
    const [code, body] = (await route(fakeClient(), '/internal/guilds/settings/change', { session: id, guildId: GUILD, rev: 0, change: { key: 'gamblingEnabled', value: false } })) as [number, { message: string; view: { settingsRev: number; settings: { gamblingEnabled: boolean }; recent: { text: string; userName: string; source: string }[] } }];
    expect(code).toBe(200);
    expect(body.message).toBe('Gambling is off.');
    expect(body.view.settings.gamblingEnabled).toBe(false);
    expect(body.view.settingsRev).toBe(1);
    expect(body.view.recent[0]).toMatchObject({ text: 'Gambling: on → off', userName: 'oct', source: 'web' });
    expect(await SettingsAudit.countDocuments({ guildId: GUILD, userId: USER, source: 'web' })).toBe(1);
  });

  it('change: a stale rev is 409 with the current settings, and nothing is saved', async () => {
    const id = await signIn();
    await route(fakeClient(), '/internal/guilds/settings/change', { session: id, guildId: GUILD, rev: 0, change: { key: 'gamblingEnabled', value: false } });
    const [code, body] = (await route(fakeClient(), '/internal/guilds/settings/change', { session: id, guildId: GUILD, rev: 0, change: { key: 'levels.weekendDoubleXp', value: true } })) as [number, { view: { settingsRev: number } }];
    expect(code).toBe(409);
    expect(body.view.settingsRev).toBe(1);
    expect((await GuildSettings.findById(GUILD).lean())?.levels?.weekendDoubleXp).toBe(false);
  });

  it('change: a rule broken is 400 with the reason; no Manage Server is 403; another server is untouched', async () => {
    const id = await signIn();
    const [code, body] = (await route(fakeClient(), '/internal/guilds/settings/change', { session: id, guildId: GUILD, rev: 0, change: { key: 'levels.rewards.add', value: { level: 5, roleId: '777777777777777777' } } })) as [number, { error: string }];
    expect(code).toBe(400);
    expect(body.error).toMatch(/Staff/);
    expect(await status(route(fakeClient(), '/internal/guilds/settings/change', { session: id, guildId: OTHER, rev: 0, change: { key: 'gamblingEnabled', value: false } }))).toBe(403);
    expect(await GuildSettings.countDocuments({ _id: OTHER })).toBe(0);
    expect(await status(route(fakeClient(), '/internal/guilds/settings/change', { session: id, guildId: GUILD, rev: 0, change: { key: 'modCaseCounter', value: 0 } }))).toBe('ZodError');
  });

  it('the edit view lists channels, roles (with why one can\'t be used) and the limits', async () => {
    const id = await signIn();
    const [, view] = (await route(fakeClient(), '/internal/guilds/settings', { session: id, guildId: GUILD })) as [number, { options: { channels: { name: string; canPost: boolean }[]; roles: { name: string; blocked: string | null }[]; limits: { maxRewardRoles: number } } }];
    expect(view.options.channels).toEqual([{ id: '555555555555555555', name: 'level-ups', kind: 'text', canPost: true }]);
    expect(view.options.roles.map((r) => r.name)).toEqual(['Staff', 'Regular']); // no @everyone
    expect(view.options.roles[0]!.blocked).toMatch(/Move my role above Staff/);
    expect(view.options.roles[1]!.blocked).toBeNull();
    expect(view.options.limits.maxRewardRoles).toBe(25);
  });
});
