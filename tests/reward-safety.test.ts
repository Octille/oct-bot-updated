import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/logger', () => ({ logError: vi.fn(), logInfo: vi.fn(), logNotice: vi.fn() }));
vi.mock('../src/services/auditLog', async (importOriginal) => ({ ...(await importOriginal<typeof import('../src/services/auditLog')>()) }));

import { PermissionFlagsBits, PermissionsBitField, type Guild, type GuildMember } from 'discord.js';
import { applyRewardRoles } from '../src/services/levelAnnounce';
import { rewardBlocker } from '../src/services/roles';
import { blockedRewards, setupChecks, setupCounts } from '../src/services/setupChecks';
import type { LevelSettings } from '../src/services/levels';

const perms = (...p: bigint[]) => new PermissionsBitField(p);
const role = (id: string, name: string, position: number, p = perms()) => ({ id, name, position, managed: false, permissions: p });
const ADMIN = role('10', 'admin', 2, perms(PermissionFlagsBits.Administrator));
const REGULAR = role('11', 'Regular', 1);
const HIGH = role('12', 'Staff', 9);

function fakeGuild(opts: { auditLog?: boolean; canPost?: boolean } = {}) {
  const me = { id: 'bot', permissions: perms(PermissionFlagsBits.ManageRoles, ...(opts.auditLog === false ? [] : [PermissionFlagsBits.ViewAuditLog])), roles: { highest: { position: 5 } } };
  const post = opts.canPost === false ? perms() : perms(PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks);
  return {
    id: 'g',
    ownerId: 'owner',
    members: { me },
    roles: { cache: new Map([[ADMIN.id, ADMIN], [REGULAR.id, REGULAR], [HIGH.id, HIGH]]) },
    channels: { cache: new Map([['c1', { id: 'c1', name: 'mod-log', permissionsFor: () => post }]]) },
  } as unknown as Guild;
}

describe('reward roles OctBot never gives', () => {
  it('a level-up gives the safe reward and skips one with Administrator', async () => {
    const guild = fakeGuild();
    const add = vi.fn(async () => {});
    const member = { guild, roles: { cache: new Map(), add, remove: vi.fn() } } as unknown as GuildMember;
    const levels = { rewards: [{ level: 1, roleId: ADMIN.id }, { level: 1, roleId: REGULAR.id }], stackRewards: true } as unknown as LevelSettings;
    const given = await applyRewardRoles(member, levels, { from: 0, to: 1 } as never);
    expect(given).toEqual([REGULAR.id]);
    expect(add).toHaveBeenCalledWith([REGULAR.id], expect.any(String));
  });

  it('the reason reads as a reward, not a self-assigned role', () => {
    const guild = fakeGuild();
    expect(rewardBlocker(ADMIN as never, guild, guild.members.me!)).toBe('admin can\'t be a reward role: it has Administrator.');
    expect(rewardBlocker(HIGH as never, guild, guild.members.me!)).toMatch(/Move my role above Staff/);
    expect(rewardBlocker(REGULAR as never, guild, guild.members.me!)).toBeNull();
    expect(blockedRewards(guild, [{ level: 1, roleId: ADMIN.id }]).get(ADMIN.id)).toBe('OctBot won\'t give this: it has Administrator.');
  });
});

describe('setup checklist', () => {
  const states = (items: ReturnType<typeof setupChecks>) => Object.fromEntries(items.map((i) => [i.id, i.state]));

  it('nothing set up: neutral items, no problems, and no audit-log item while the mod log is off', () => {
    const s = states(setupChecks(fakeGuild({ auditLog: false }), {}));
    expect(s).toEqual({ modlog: 'todo', rewards: 'todo', drops: 'todo', events: 'todo', voicestatus: 'ok' });
  });

  it('real problems are red: a blocked reward role, the audit log missing while the mod log is on, a channel OctBot can\'t post in', () => {
    const s = states(setupChecks(fakeGuild({ auditLog: false, canPost: false }), {
      modLogChannelId: 'c1',
      levels: { announce: 'channel', channelId: 'c1', rewards: [{ level: 1, roleId: ADMIN.id }] },
    }));
    expect(s).toMatchObject({ modlog: 'problem', auditlog: 'problem', levelups: 'problem', rewards: 'problem' });
  });

  it('the picker gets the item ids; music-player channels fold into one', () => {
    const counts = setupCounts([
      { id: 'music-channel-1', label: 'Music player channel', state: 'problem', section: 'music' },
      { id: 'music-channel-2', label: 'Music player channel', state: 'problem', section: 'music' },
      { id: 'rewards', label: 'Reward roles', state: 'problem', section: 'levels' },
      { id: 'events', label: 'Weekly events', state: 'todo', section: 'events' },
      { id: 'modlog', label: 'Mod log', state: 'ok', section: 'moderation' },
    ]);
    expect(counts).toEqual({ problems: 2, toSetUp: 1, problemIds: ['music-channel', 'rewards'], todoIds: ['events'] });
  });
});
