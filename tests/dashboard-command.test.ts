import { describe, expect, it, vi } from 'vitest';
import { MessageFlags } from 'discord.js';

vi.mock('../src/lib/logger', () => ({ logError: vi.fn(), logInfo: vi.fn(), logNotice: vi.fn() }));

import '../src/framework/registry';
import { getCommandList } from '../src/framework/commandList';
import { dashboardReply } from '../src/commands/utility/dashboard';
import { env } from '../src/config/env';

/** The reply's text and link button. */
function parts(reply: ReturnType<typeof dashboardReply>) {
  const json = JSON.stringify((reply.components ?? []).map((c) => ('toJSON' in c ? c.toJSON() : c)));
  const url = /"url":"([^"]+)"/.exec(json)?.[1];
  const label = /"label":"([^"]+)"/.exec(json)?.[1];
  return { json, url, label, flags: reply.flags as number };
}

describe('/dashboard', () => {
  const site = env.SITE_URL.replace(/\/$/, '');

  it('with Manage Server: that server\'s dashboard, for settings and music', () => {
    const p = parts(dashboardReply({ id: '1353180874295873637', name: 'Test', canManage: true }));
    expect(p.url).toBe(`${site}/dashboard/1353180874295873637`);
    expect(p.label).toBe('Open dashboard');
    expect(p.json).toContain("Change OctBot's settings and control music for **Test**.");
    expect(p.flags & MessageFlags.Ephemeral).toBeTruthy();
    expect(p.flags & MessageFlags.IsComponentsV2).toBeTruthy();
  });

  it('without Manage Server: the server\'s Music page', () => {
    const p = parts(dashboardReply({ id: '1353180874295873637', name: 'Test', canManage: false }));
    expect(p.url).toBe(`${site}/dashboard/1353180874295873637#music`);
    expect(p.json).toContain('Settings need **Manage Server**');
  });

  it('in DMs: the dashboard\'s server picker', () => {
    const p = parts(dashboardReply(null));
    expect(p.url).toBe(`${site}/dashboard`);
    expect(p.json).toContain('Pick a server');
  });

  it('links carry nothing but the server ID', () => {
    const p = parts(dashboardReply({ id: '42', name: 'Some Server', canManage: false }));
    expect(new URL(p.url!).search).toBe('');
    expect(p.url).not.toMatch(/Some|Server/);
  });

  it('is a public command, listed under Utility in /help', () => {
    const cmd = getCommandList().find((c) => c.data.name === 'dashboard')!;
    expect(cmd.category).toBe('utility');
    expect(cmd.data.toJSON().default_member_permissions ?? null).toBeNull();
  });
});
