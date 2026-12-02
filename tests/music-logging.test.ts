import { beforeEach, describe, expect, it, vi } from 'vitest';

// Everything logError gets is what the console and the private error channel receive
const logged = vi.hoisted(() => ({ errors: [] as string[], info: [] as string[] }));
vi.mock('../src/lib/logger', () => ({
  logError: vi.fn((context: string, err: unknown) => void logged.errors.push(`${context} ${err instanceof Error ? `${err.message}\n${err.stack ?? ''}` : String(err)}`)),
  logInfo: vi.fn((context: string, message: string) => void logged.info.push(`${context} ${message}`)),
  logNotice: vi.fn(),
}));

import type { Player } from 'lavalink-client';
import type { User } from 'discord.js';
import { scrubQuery, search } from '../src/music/play';
import { describeRanking } from '../src/music/suggest';

const QUERY = 'secret song by somebody';
const user = { id: '1' } as User;
const encoded = encodeURIComponent(QUERY);

function player(result: unknown): Player {
  return {
    node: { info: { sourceManagers: ['youtube', 'soundcloud'] } },
    search: vi.fn(async () => {
      if (result instanceof Error) throw result;
      return result;
    }),
  } as unknown as Player;
}

const leaks = (text: string) => [QUERY, encoded, encoded.replace(/%20/g, '+'), 'secret song'].filter((q) => text.includes(q));

describe('music logs never carry what was searched (docs/PRIVACY.md)', () => {
  beforeEach(() => {
    logged.errors.length = 0;
    logged.info.length = 0;
  });

  it('a Lavalink load error logs the source and error type, not the query (or its URL)', async () => {
    const res = await search(player({
      loadType: 'error',
      exception: { message: `Something broke loading ytmsearch:${QUERY}`, cause: `java.io.IOException: GET https://music.example/search?q=${encoded} failed\n  at x`, severity: 'fault' },
    }), QUERY, user, 'ytmsearch');
    expect(res.failure).toBe('source');
    expect(logged.errors).toHaveLength(1);
    expect(logged.errors[0]).toContain('ytmsearch search');
    expect(logged.errors[0]).toContain('[search]');
    expect(leaks(logged.errors[0]!)).toEqual([]);
    // The error text also feeds the "YouTube blocked" note
    expect(leaks(res.error ?? '')).toEqual([]);
  });

  it('a request that throws (Lavalink unreachable) logs no query, even URL-encoded in the message or stack', async () => {
    const res = await search(player(new Error(`fetch failed: http://lavalink:2333/v4/loadtracks?identifier=scsearch%3A${encoded}`)), QUERY, user, 'scsearch[0,20]');
    expect(res.failure).toBe('client');
    expect(logged.errors).toHaveLength(1);
    expect(logged.errors[0]).toMatch(/music search \(scsearch search\)/);
    expect(leaks(logged.errors[0]!)).toEqual([]);
  });

  it('a link that fails is logged as "link", without the link', async () => {
    const link = 'https://soundcloud.com/someone/private-track';
    await search(player({ loadType: 'error', exception: { message: `Unknown file format for ${link}` } }), link, user);
    expect(logged.errors[0]).toContain('a link');
    expect(logged.errors[0]).not.toContain('private-track');
  });

  it('the ranking note has the source and counts, never the words or the songs', () => {
    const line = describeRanking('Spotify + Deezer popularity', [
      { track: { info: { title: 'Secret Song', author: 'Somebody' } }, tier: 1, popularity: 80 },
    ] as never);
    expect(line).toBe('via Spotify + Deezer popularity: 1 result (top: tier 1/popularity 80)');
  });

  it('scrubQuery blanks every form of the query', () => {
    expect(scrubQuery(`a ${QUERY} b ${encoded} c ${encoded.replace(/%20/g, '+')}`, QUERY)).toBe('a [search] b [search] c [search]');
  });
});
