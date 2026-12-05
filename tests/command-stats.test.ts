import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/logger', () => ({ logError: vi.fn(), logInfo: vi.fn(), logNotice: vi.fn() }));

import { useTestDatabase } from './helpers/db';
import { CommandUse, commandUsage, noteCommandUse } from '../src/services/commandStats';

const DAY = 86_400_000;

describe('command usage stats', () => {
  useTestDatabase();

  it('counts uses per command per day, with no user data, and sums a window of days', async () => {
    const now = new Date('2026-12-10T12:00:00Z');
    for (const c of ['fish', 'fish', 'daily']) noteCommandUse(c, now);
    noteCommandUse('fish', new Date(now.getTime() - DAY));
    noteCommandUse('work', new Date(now.getTime() - 9 * DAY)); // outside a 7-day window
    await new Promise((r) => setTimeout(r, 300));

    expect(await commandUsage(7, now)).toEqual([{ command: 'fish', uses: 3 }, { command: 'daily', uses: 1 }]);
    expect(await commandUsage(1, now)).toEqual([{ command: 'fish', uses: 2 }, { command: 'daily', uses: 1 }]);
    const doc = await CommandUse.findOne({ command: 'daily' }).lean();
    expect(Object.keys(doc!).sort()).toEqual(['_id', 'command', 'day', 'players', 'servers', 'uses']);
  });
});
