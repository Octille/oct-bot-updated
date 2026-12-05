import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/logger', () => ({ logError: vi.fn(), logInfo: vi.fn(), logNotice: vi.fn() }));

import { useTestDatabase } from './helpers/db';
import { CommandUse, commandUsage, isCommandName, noteUse } from '../src/services/commandStats';
import { loadProfileDetailed } from '../src/services/economy';
import { backfillActivity, reachReport, RELAUNCH } from '../src/services/reach';
import { Transaction } from '../src/models/Transaction';
import { User } from '../src/models/User';
import { dayNumber } from '../src/game/streaks';

const DAY = 86_400_000;
const settle = () => new Promise((r) => setTimeout(r, 50));

describe('usage counter and Reach report', () => {
  useTestDatabase();

  it('counts uses with distinct players and servers (numbers only); events and buttons aren\'t commands', async () => {
    const now = new Date('2026-12-06T12:00:00Z');
    noteUse('tts say', { userId: 'a', guildId: 'g1' }, now);
    noteUse('tts say', { userId: 'a', guildId: 'g1' }, now);
    noteUse('tts say', { userId: 'b', guildId: 'g2' }, now);
    noteUse('music.track', { userId: 'a', guildId: 'g1' }, now);
    noteUse('button:shop', { userId: 'a' }, now);
    await settle();
    const row = await CommandUse.findOne({ day: dayNumber(now), command: 'tts say' }).lean();
    expect(row).toMatchObject({ uses: 3, players: 2, servers: 2 });
    expect(JSON.stringify(await CommandUse.find().lean())).not.toContain('"a"');
    expect((await commandUsage(1, now)).map((c) => c.command)).toEqual(['tts say']);
    for (const n of ['_all', 'music.track', 'button:shop', 'lookup:isrc', 'server.join']) expect(isCommandName(n)).toBe(false);
    expect(isCommandName('play')).toBe(true);
  });

  it('a profile counts one day per day, keeps its first day, and its last command', async () => {
    await loadProfileDetailed('300000000000000001', 'work');
    await loadProfileDetailed('300000000000000001', 'fish');
    const p = await User.findById('300000000000000001').lean();
    expect(p?.activity).toMatchObject({ daysActive: 1, lastSeenDay: dayNumber(new Date()), lastCommand: 'fish' });
    expect(p?.activity?.firstSeenAt).toBeInstanceOf(Date);
  });

  it('return rates, new players and where they stop', async () => {
    const today = dayNumber(new Date());
    const at = (d: number) => new Date(d * DAY + 3_600_000);
    const relaunch = dayNumber(RELAUNCH);
    await User.insertMany([
      // New, came back 8 days later
      { _id: '310000000000000001', activity: { firstSeenAt: at(today - 10), lastSeenDay: today - 2, daysActive: 4, lastCommand: 'fish' } },
      // New, first day only, gone since: stopped at /work
      { _id: '310000000000000002', activity: { firstSeenAt: at(today - 9), lastSeenDay: today - 9, daysActive: 1, lastCommand: 'work' } },
      // A veteran back since the relaunch, and one who isn't
      { _id: '310000000000000003', migratedFromV2: true, activity: { firstSeenAt: at(relaunch + 1), lastSeenDay: today, daysActive: 2, lastCommand: 'play' } },
      { _id: '310000000000000004', migratedFromV2: true },
    ]);
    noteUse('server.join', { guildId: 'g9' });
    noteUse('play', { userId: 'x', guildId: 'g9' });
    noteUse('_all', { userId: 'x', guildId: 'g9' });
    await settle();
    const r = await reachReport(7);
    expect(r.joins).toBe(1);
    expect(r.topCommands[0]).toEqual({ command: 'play', uses: 1 });
    expect(r.perDay.at(-1)).toMatchObject({ uses: 1, players: 1, servers: 1 });
    expect(r.veteransBack).toBe(1);
    expect(r.veterans).toBe(2);
    expect(r.returning.d1.eligible).toBeGreaterThanOrEqual(2);
    expect(r.returning.d7.back).toBeGreaterThanOrEqual(1);
    expect(r.stops).toEqual([{ command: 'work', players: 1 }]);
  });

  it('the backfill runs once, from the coin log (not the migration)', async () => {
    const id = '320000000000000001';
    await User.create({ _id: id });
    const d = (n: number) => new Date(Date.now() - n * DAY);
    await Transaction.insertMany([
      { userId: id, kind: 'wallet', delta: 100, source: 'work', at: d(5) },
      { userId: id, kind: 'wallet', delta: 100, source: 'fish', at: d(3) },
      { userId: id, kind: 'wallet', delta: 5000, source: 'migration.v2', at: d(9) },
    ]);
    await backfillActivity();
    const p = await User.findById(id).lean();
    expect(p?.activity?.daysActive).toBe(2);
    expect(dayNumber(p!.activity!.firstSeenAt!)).toBe(dayNumber(d(5)));
    await User.updateOne({ _id: id }, { $set: { 'activity.daysActive': 0 } });
    await backfillActivity();
    expect((await User.findById(id).lean())?.activity?.daysActive).toBe(0);
  });
});
