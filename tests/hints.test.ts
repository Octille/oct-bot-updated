import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/logger', () => ({ logError: vi.fn(), logInfo: vi.fn(), logNotice: vi.fn() }));

import type { ChatInputCommandInteraction } from 'discord.js';
import { useTestDatabase } from './helpers/db';
import * as eco from '../src/services/economy';
import { User } from '../src/models/User';
import { GuildSettings } from '../src/models/GuildSettings';
import { CommandUse } from '../src/services/commandStats';
import { economyHint, hintsOff, invalidateHints, noteHintFollowed, pickHint } from '../src/services/hints';
import { STARTER_DONE } from '../src/content/starter';

const settle = () => new Promise((r) => setTimeout(r, 50));
function fakeInteraction(guildId: string | null = 'g1') {
  const sent: unknown[] = [];
  return { i: { replied: true, deferred: false, guildId, followUp: async (m: unknown) => void sent.push(m) } as unknown as ChatInputCommandInteraction, sent };
}

describe('economy hints', () => {
  useTestDatabase();

  it('picks the most useful hint: getting started, then daily, then a tip', async () => {
    const p = await eco.loadProfile('400000000000000001');
    expect(pickHint(p).text).toMatch(/Getting started/);
    const done = { ...p, onboarding: { ...p.onboarding, step: STARTER_DONE } } as never;
    expect(pickHint(done).command).toBe('daily');
    const claimed = { ...(done as object), streak: { lastDaily: new Date() } } as never;
    expect(['fish', 'work', 'quests', 'menu']).toContain(pickHint(claimed).command);
  });

  it('at most one a day per player across servers, counted, and followed hints count too', async () => {
    const p = await eco.loadProfile('400000000000000002');
    const a = fakeInteraction('g1');
    const b = fakeInteraction('g2');
    await economyHint(a.i, p);
    await economyHint(b.i, { ...p, hintDay: null } as never);
    expect(a.sent.length + b.sent.length).toBe(1);
    noteHintFollowed(p._id, 'work', 'g1');
    await settle();
    const today = Math.floor(Date.now() / 86_400_000);
    expect((await CommandUse.findOne({ day: today, command: 'hint.shown' }).lean())?.uses).toBe(1);
    expect((await CommandUse.findOne({ day: today, command: 'hint.used' }).lean())?.uses).toBe(1);
    // Followed only once
    noteHintFollowed(p._id, 'work', 'g1');
    await settle();
    expect((await CommandUse.findOne({ day: today, command: 'hint.used' }).lean())?.uses).toBe(1);
  });

  it('never in servers that turned them off, or for players who said "don\'t show these"', async () => {
    const p = await eco.loadProfile('400000000000000003');
    await GuildSettings.create({ _id: 'g-off', economyHints: false });
    invalidateHints('g-off');
    const off = fakeInteraction('g-off');
    await economyHint(off.i, p);
    expect(off.sent).toHaveLength(0);
    await hintsOff(p._id);
    const q = (await User.findById(p._id).lean()) as never;
    const other = fakeInteraction('g1');
    await economyHint(other.i, q);
    expect(other.sent).toHaveLength(0);
  });
});
