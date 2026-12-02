import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/logger', () => ({ logError: vi.fn(), logInfo: vi.fn(), logNotice: vi.fn() }));

import { DisconnectWatch, healthResponse, noteStart, setHealthSource } from '../src/services/monitor';

describe('monitoring', () => {
  it('alerts once after 2 minutes disconnected, then once when back', () => {
    const w = new DisconnectWatch();
    expect(w.check(true, 0)).toBeNull();
    expect(w.check(false, 1_000)).toBeNull();
    expect(w.check(false, 60_000)).toBeNull(); // a short blip: nothing
    expect(w.check(false, 121_000)).toMatch(/disconnected from Discord for 2 minutes/);
    expect(w.check(false, 200_000)).toBeNull(); // not again
    expect(w.check(true, 301_000)).toMatch(/connected to Discord again \(was down for 5 min\)/);
    expect(w.check(false, 302_000)).toBeNull();
    expect(w.check(true, 303_000)).toBeNull(); // short blip, no alert was sent: no "back" message
  });

  it('counts starts in the last 15 minutes (a crash loop is 3)', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'octbot-')), 'starts.json');
    expect(noteStart(0, file)).toBe(1);
    expect(noteStart(60_000, file)).toBe(2);
    expect(noteStart(120_000, file)).toBe(3);
    expect(noteStart(120_000 + 16 * 60_000, file)).toBe(1); // the old ones aged out
  });

  it('/health: 200 when connected to Discord, 503 otherwise', () => {
    setHealthSource(() => undefined);
    expect(healthResponse().status).toBe(503);
    setHealthSource(() => ({ isReady: () => true, ws: { status: 0, ping: 42 }, guilds: { cache: { size: 89 } } }) as never);
    expect(healthResponse()).toEqual({ status: 200, body: 'ok 89 servers, ping 42ms' });
  });
});
