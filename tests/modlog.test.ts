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

  it('nickname changes by moderators, not people renaming themselves', () => {
    expect(text(entry(AuditLogEvent.MemberUpdate, { changes: [{ key: 'nick', old: 'Oct', new: 'Bob' }] }))).toContain('**Nickname:** Oct → Bob');
    expect(describeAuditEntry(entry(AuditLogEvent.MemberUpdate, { executorId: 'member', changes: [{ key: 'nick', new: 'me' }] }), BOT)).toBeNull();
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
      .toBe('messages | Message deleted | **Deleted:** 2 messages by <@member> (`member`) in <#c1> / **By:** <@mod> (`mod`)');
    expect(text(entry(AuditLogEvent.MessageBulkDelete, { targetId: 'c1', extra: { count: 40 } }))).toContain('**Deleted:** 40 messages in <#c1>');
  });

  it('other audit log actions (invites, webhooks, emoji…) are not logged', () => {
    expect(describeAuditEntry(entry(AuditLogEvent.InviteCreate), BOT)).toBeNull();
    expect(describeAuditEntry(entry(AuditLogEvent.EmojiCreate), BOT)).toBeNull();
  });
});

describe('mod log categories', () => {
  it('Members and Messages are on by default; Roles and Channels off', () => {
    expect(modLogCategories(null)).toEqual({ members: true, messages: true, roles: false, channels: false });
    expect(modLogCategories({ roles: true, members: false })).toEqual({ members: false, messages: true, roles: true, channels: false });
  });

  it('/settings warns when OctBot can\'t see the audit log, and has a toggle per category', () => {
    const view = (canViewAuditLog?: boolean) => settingsScreen('moderation', { modLogChannelId: 'c1' }, 'owner', undefined, { canViewAuditLog });
    expect(view(false).embeds[0]!.toJSON().description).toMatch(/I can't see the audit log.*View Audit Log/);
    expect(view(true).embeds[0]!.toJSON().description).not.toMatch(/audit log\*\*/);
    const labels = view(true).components.flatMap((r) => r.toJSON().components).map((c) => ('label' in c ? c.label : null)).filter(Boolean);
    expect(labels).toEqual(['Back', 'Members: On', 'Messages: On', 'Roles: Off', 'Channels: Off']);
  });
});
