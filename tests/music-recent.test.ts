import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Track } from 'lavalink-client';

vi.mock('../src/lib/logger', () => ({ logError: vi.fn(), logInfo: vi.fn(), logNotice: vi.fn() }));

import { clearRecent, noteRecent, recentChoices, recentRules } from '../src/music/recent';
import { parseSuggestion } from '../src/music/suggest';

const t = (title: string, author = 'Steve Lacy', seconds = 130) => ({ info: { title, author, duration: seconds * 1000, identifier: title } }) as unknown as Track;

beforeEach(() => clearRecent());

describe('/play with an empty box: your recent songs', () => {
  it('newest first, as suggestion text /play reads back as that exact song', () => {
    noteRecent('u1', { track: t('C U Girl'), query: 'c u girl' });
    noteRecent('u1', { track: t('Bad Habit', 'Steve Lacy', 232), query: 'bad habit' });
    expect(recentChoices('u1')).toEqual([
      { name: 'Bad Habit - Steve Lacy [3:52]', value: 'Bad Habit - Steve Lacy [3:52]' },
      { name: 'C U Girl - Steve Lacy [2:10]', value: 'C U Girl - Steve Lacy [2:10]' },
    ]);
    expect(parseSuggestion(recentChoices('u1')[0]!.value)).toMatchObject({ title: 'Bad Habit', author: 'Steve Lacy', duration: 232_000 });
    expect(recentChoices('u2')).toEqual([]); // only your own
  });

  it('playing one again moves it to the top; at most 10', () => {
    for (let i = 0; i < 12; i++) noteRecent('u1', { track: t(`Song ${i}`), query: `song ${i}` });
    noteRecent('u1', { track: t('Song 5'), query: 'song 5' });
    const names = recentChoices('u1').map((c) => c.name);
    expect(names).toHaveLength(recentRules.perUser);
    expect(names[0]).toMatch(/^Song 5 /);
    expect(names.filter((n) => n.startsWith('Song 5 '))).toHaveLength(1);
    expect(names).not.toContain('Song 0 - Steve Lacy [2:10]');
  });

  it('playlists by their link (when it fits); long names and links stay within Discord\'s 100 characters', () => {
    noteRecent('u1', { track: t('x'), playlist: "Today's Top Hits", query: 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M' });
    noteRecent('u1', { track: t('y'), playlist: 'Long', query: `https://example.com/${'a'.repeat(100)}` });
    noteRecent('u1', { track: t('z'.repeat(150)), query: 'z' });
    const list = recentChoices('u1');
    expect(list).toHaveLength(2);
    expect(list[1]).toEqual({ name: "Today's Top Hits (playlist)", value: 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M' });
    expect(list.every((c) => c.name.length <= 100 && c.value.length <= 100)).toBe(true);
  });
});
