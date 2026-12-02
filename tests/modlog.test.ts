import { describe, expect, it, vi } from 'vitest';
import { AuditLogEvent } from 'discord.js';

vi.mock('../src/lib/logger', () => ({ logError: vi.fn(), logInfo: vi.fn(), logNotice: vi.fn() }));

import { describeAuditEntry, modLogCategories, type AuditEntry } from '../src/services/auditLog';
import { settingsScreen } from '../src/ui/settings';

const BOT = 'bot';
const entry = (action: AuditLogEvent, o: Partial<AuditEntry> = {}): AuditEntry => ({
  action, executorId: 'mod', targetId: 'member', reason: null, changes: [], extra: null, createdTimestamp: 0, ...o,
});
const text = (e: AuditEntry) => {
  const d = describeAuditEntry(e, BOT);
  return d ? `${d.category} | ${d.title} | ${d.lines.join(' / ')}` : null;
};

describe('audit log entries in the mod log', () => {
  it('bans, kicks and unbans show who, whom and why', () => {
    expect(text(entry(AuditLogEvent.MemberBanAdd, { reason: 'spam' }))).toBe('members | Banned | **User:** <@member> (`member`) / **By:** <@mod> (`mod`) / **Reason:** spam');
    expect(text(entry(AuditLogEvent.MemberKick))).toMatch(/^members \| Kicked \|/);
    expect(text(entry(AuditLogEvent.MemberBanRemove))).toMatch(/^members \| Unbanned \|/);
  });

  it('actions made by OctBot itself are skipped (its commands log them already: one entry per action)', () => {
    for (const action of [AuditLogEvent.MemberBanAdd, AuditLogEvent.MemberRoleUpdate, AuditLogEvent.MessageBulkDelete]) {
      expect(describeAuditEntry(entry(action, { executorId: BOT }), BOT)).toBeNull();
    }
  });

  it('timeouts and their removal', () => {
    const until = '2026-12-03T10:00:00.000Z';
    expect(text(entry(AuditLogEvent.MemberUpdate, { changes: [{ key: 'communication_disabled_until', new: until }] })))
      .toContain(`Timed out | **User:** <@member> (\`member\`) / **Until:** <t:${Date.parse(until) / 1000}:f>`);
    expect(text(entry(AuditLogEvent.MemberUpdate, { changes: [{ key: 'communication_disabled_until', old: until }] }))).toMatch(/Timeout removed/);
  });

  it('nickname changes, by moderators or by the member themselves', () => {
    expect(text(entry(AuditLogEvent.MemberUpdate, { changes: [{ key: 'nick', old: 'Oct', new: 'Bob' }] }))).toContain('Nickname changed | **User:** <@member> (`member`) / **Nickname:** Oct → Bob');
    expect(text(entry(AuditLogEvent.MemberUpdate, { executorId: 'member', changes: [{ key: 'nick', new: 'me' }] }))).toContain('Nickname changed (by themselves)');
  });

  it('voice: disconnects and moves, with the count when Discord groups them', () => {
    expect(text(entry(AuditLogEvent.MemberDisconnect, { targetId: null, extra: { count: 1 } }))).toBe('voice | Disconnected from voice | **Disconnected:** 1 member / **By:** <@mod> (`mod`)');
    expect(text(entry(AuditLogEvent.MemberMove, { targetId: null, extra: { channel: { id: 'vc2' }, count: 3 } }))).toBe('voice | Moved in voice (3 actions) | **Moved:** 3 members to <#vc2> / **By:** <@mod> (`mod`)');
    expect(text(entry(AuditLogEvent.MemberUpdate, { changes: [{ key: 'mute', old: false, new: true }] }))).toMatch(/^voice \| Server muted \|/);
  });

  it('every other area has its own wording', () => {
    expect(text(entry(AuditLogEvent.GuildUpdate, { changes: [{ key: 'name', old: 'A', new: 'B' }, { key: 'icon_hash', new: 'x' }] }))).toBe('server | Server settings changed | **Renamed:** A → B / **Changed:** icon hash / **By:** <@mod> (`mod`)');
    expect(text(entry(AuditLogEvent.InviteCreate, { changes: [{ key: 'code', new: 'abc' }, { key: 'channel_id', new: 'c1' }, { key: 'max_uses', new: 5 }] }))).toContain('invites | Invite created | **Invite:** discord.gg/abc to <#c1> / **Max uses:** 5');
    expect(text(entry(AuditLogEvent.WebhookCreate, { changes: [{ key: 'name', new: 'Hook' }, { key: 'channel_id', new: 'c1' }] }))).toContain('webhooks | Webhook created | **Webhook:** Hook in <#c1>');
    expect(text(entry(AuditLogEvent.BotAdd, { targetId: 'b2' }))).toContain('webhooks | Bot added | **Bot:** <@b2>');
    expect(text(entry(AuditLogEvent.EmojiCreate, { changes: [{ key: 'name', new: 'pog' }] }))).toContain('emojis | Emoji added | **Emoji:** :pog:');
    expect(text(entry(AuditLogEvent.SoundboardSoundDelete, { changes: [{ key: 'name', old: 'boom' }] }))).toContain('emojis | Soundboard sound deleted | **Sound:** boom');
    expect(text(entry(AuditLogEvent.ThreadCreate, { targetId: 't1', changes: [{ key: 'name', new: 'help' }] }))).toContain('threads | Thread created | **Thread:** <#t1> (help)');
    expect(text(entry(AuditLogEvent.GuildScheduledEventCreate, { changes: [{ key: 'name', new: 'Movie night' }] }))).toContain('threads | Event created | **Event:** Movie night');
    expect(text(entry(AuditLogEvent.AutoModerationBlockMessage, { executorId: 'automod', extra: { channel: { id: 'c1' }, autoModerationRuleName: 'No slurs' } })))
      .toBe('automod | AutoMod blocked a message | **User:** <@member> (`member`) in <#c1> / **Rule:** No slurs / **By:** <@automod> (`automod`)');
    expect(text(entry(AuditLogEvent.MessagePin, { extra: { channel: { id: 'c1' }, messageId: 'm1' } }))).toContain('[jump](https://discord.com/channels//c1/m1)');
    expect(text(entry(AuditLogEvent.MemberPrune, { targetId: null, extra: { removed: 4, days: 30 } }))).toContain('**Removed:** 4 members inactive for 30 days');
    expect(text(entry(AuditLogEvent.OnboardingUpdate, { changes: [{ key: 'enabled', new: true }] }))).toMatch(/^server \| Onboarding changed \| \*\*Changed:\*\* enabled/);
  });

  it('every action type Discord defines is logged, and unknown future ones fall back to "Other"', () => {
    const types = Object.values(AuditLogEvent).filter((v): v is number => typeof v === 'number');
    expect(types.length).toBeGreaterThan(60);
    for (const t of types) {
      const d = describeAuditEntry(entry(t), BOT);
      expect(d, AuditLogEvent[t]).not.toBeNull();
      expect(d!.category, AuditLogEvent[t]).not.toBe('other'); // all of today's types have a home
    }
    // Newer types discord.js doesn't name yet, seen in a real server
    expect(text(entry(192 as AuditLogEvent, { executorId: 'musicbot', targetId: 'vc1' }))).toBe('channels | Voice channel status set | **Channel:** <#vc1> / **By:** <@musicbot> (`musicbot`)');
    expect(text(entry(193 as AuditLogEvent, { targetId: 'vc1' }))).toMatch(/^channels \| Voice channel status cleared/);
    expect(text(entry(999 as AuditLogEvent, { targetId: 'x1' }))).toBe('other | Action 999 | **Action:** action 999 on `x1` / **By:** <@mod> (`mod`)');
  });

  it('member role changes list the roles added and removed', () => {
    const e = entry(AuditLogEvent.MemberRoleUpdate, { changes: [{ key: '$add', new: [{ id: 'r1', name: 'Mods' }] }, { key: '$remove', new: [{ id: 'r2', name: 'Muted' }] }] });
    expect(text(e)).toBe('members | Roles changed | **User:** <@member> (`member`) / **Added:** <@&r1> / **Removed:** <@&r2> / **By:** <@mod> (`mod`)');
  });

  it('roles and channels: created, edited (what changed), deleted (by name)', () => {
    expect(text(entry(AuditLogEvent.RoleCreate, { targetId: 'r1', changes: [{ key: 'name', new: 'VIP' }] }))).toMatch(/^roles \| Role created \| \*\*Role:\*\* <@&r1> \(VIP\)/);
    expect(text(entry(AuditLogEvent.RoleUpdate, { targetId: 'r1', changes: [{ key: 'name', old: 'VIP', new: 'VIPs' }, { key: 'color', old: 0, new: 1 }] })))
      .toContain('**Renamed:** VIP → VIPs / **Changed:** color');
    expect(text(entry(AuditLogEvent.RoleDelete, { targetId: 'r1', changes: [{ key: 'name', old: 'VIP' }] }))).toContain('**Role:** VIP');
    expect(text(entry(AuditLogEvent.ChannelDelete, { targetId: 'c1', changes: [{ key: 'name', old: 'general' }] }))).toMatch(/^channels \| Channel deleted \| \*\*Channel:\*\* #general/);
    expect(text(entry(AuditLogEvent.ChannelOverwriteUpdate, { targetId: 'c1' }))).toMatch(/^channels \| Channel permissions changed/);
  });

  it('deleted messages: who deleted whose, how many, where; never the text', () => {
    expect(text(entry(AuditLogEvent.MessageDelete, { extra: { channel: { id: 'c1' }, count: 2 } })))
      .toBe('messages | Message deleted (2 actions) | **Deleted:** 2 messages by <@member> (`member`) in <#c1> / **By:** <@mod> (`mod`)');
    expect(text(entry(AuditLogEvent.MessageBulkDelete, { targetId: 'c1', extra: { count: 40 } }))).toContain('**Deleted:** 40 messages in <#c1>');
  });

});

describe('mod log categories', () => {
  it('everything is on by default; saved choices win', () => {
    expect(Object.values(modLogCategories(null)).every(Boolean)).toBe(true);
    expect(modLogCategories({ roles: false, members: null })).toMatchObject({ members: true, roles: false, voice: true });
  });

  it('/settings warns when OctBot can\'t see the audit log, and picks categories with one menu', () => {
    const view = (canViewAuditLog?: boolean) => settingsScreen('moderation', { modLogChannelId: 'c1' }, 'owner', undefined, { canViewAuditLog });
    expect(view(false).embeds[0]!.toJSON().description).toMatch(/I can't see the audit log.*View Audit Log/);
    expect(view(true).embeds[0]!.toJSON().description).not.toMatch(/audit log\*\*/);
    const menu = view(true).components.flatMap((r) => r.toJSON().components).find((c) => 'options' in c && (c as { custom_id: string }).custom_id.endsWith('mlcats')) as { options: { label: string; default?: boolean }[]; max_values: number };
    expect(menu.options.map((o) => o.label)).toEqual(['Members', 'Voice', 'Messages', 'Roles', 'Channels', 'Server', 'Invites', 'Webhooks & integrations', 'Emojis & stickers', 'Threads & events', 'AutoMod', 'Other']);
    expect(menu.options.every((o) => o.default)).toBe(true);
    expect(menu.max_values).toBe(12);
    const off = settingsScreen('moderation', { modLogChannelId: 'c1', modLogEvents: { automod: false } }, 'owner').embeds[0]!.toJSON().description!;
    expect(off).toContain('**Not logged:** AutoMod');
  });
});
