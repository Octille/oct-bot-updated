import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Player, Track } from 'lavalink-client';
import { useTestDatabase } from './helpers/db';

vi.mock('../src/lib/logger', () => ({ logError: vi.fn(), logInfo: vi.fn(), logNotice: vi.fn() }));

import {
  canHost, castVote, closeVote, filterValues, karaokeRefusal, earnsXp, endSession, karaokeRules, karaokeSession, leaveLine, lineAt, newSession, rewardDay, scoreboard, signUp,
  signUpProblem, startSession, takeNext, type Entry, type Session,
} from '../src/music/karaoke';
import { applyVocals, endKaraoke, isBackingFor, isKaraokeTrack, wantsFilter } from '../src/music/karaokeLive';
import { karaokePanel, lyricLines } from '../src/music/karaokePanel';
import { karaokeView } from '../src/music/web';
import { awardKaraokeXp } from '../src/services/levels';
import { KaraokeReward } from '../src/models/KaraokeReward';
import { MemberLevel } from '../src/models/MemberLevel';
import { deleteKaraokeRewards, exportKaraokeRewards } from '../src/tools/karaoke-rewards';
import { getCommandList } from '../src/framework/commandList';
import '../src/framework/registry';

useTestDatabase();

const track = (title: string) => ({ encoded: `enc:${title}`, info: { title, author: 'A', duration: 200_000 }, userData: {} }) as unknown as Track;
const entry = (userId: string, title = `Song of ${userId}`, o: Partial<Entry> = {}): Entry =>
  ({ userId, name: `Name ${userId}`, song: { title, author: 'A', duration: 200_000 }, track: track(title), backing: false, synced: true, ...o });
const session = (o: Partial<Session> = {}) => Object.assign(newSession({ guildId: 'g1', textChannelId: 't1', voiceChannelId: 'v1', starterId: 'host', lyricsOff: false }), o);

describe('the line: sign-up and turns', () => {
  it('first come, first sung; one song per singer; Leave the line', () => {
    const s = session();
    expect(signUp(s, entry('a'))).toBe(1);
    expect(signUp(s, entry('b'))).toBe(2);
    expect(signUp(s, entry('a', 'Another'))).toMatch(/already in line with \*\*Song of a\*\*/);
    expect(leaveLine(s, 'a')).toBe(true);
    expect(leaveLine(s, 'a')).toBe(false);
    expect(signUp(s, entry('a', 'Another'))).toBe(2);
    expect(takeNext(s)?.userId).toBe('b');
    expect(takeNext(s)?.song.title).toBe('Another');
    expect(takeNext(s)).toBeNull();
  });

  it('20 singers at most; the one singing can sign up again', () => {
    const s = session();
    for (let i = 0; i < karaokeRules.maxSingers; i++) signUp(s, entry(`u${i}`));
    expect(signUpProblem(s, 'late')).toMatch(/line is full \(20 singers\)/);
    s.current = takeNext(s);
    expect(signUpProblem(s, 'u0')).toBeNull();
  });

  it('host buttons: whoever started it, or Manage Channels', () => {
    const s = session();
    expect(canHost(s, 'host', false)).toBe(true);
    expect(canHost(s, 'someone', false)).toBe(false);
    expect(canHost(s, 'someone', true)).toBe(true);
  });
});

describe('music controls during karaoke (/music, the panel, the dashboard)', () => {
  it('queue changes are refused; skip is for the host, Manage Channels or the singer; the rest works', () => {
    const s = session({ phase: 'singing', current: entry('singer') });
    for (const a of ['add', 'requeue', 'jump', 'move', 'remove', 'shuffle', 'loop', 'clear', 'back']) expect(karaokeRefusal(s, a, 'host', true), a).toMatch(/Karaoke is on/);
    expect(karaokeRefusal(s, 'skip', 'listener', false)).toMatch(/only <@host>/);
    expect(karaokeRefusal(s, 'skip', 'host', false)).toBeNull();
    expect(karaokeRefusal(s, 'skip', 'mod', true)).toBeNull();
    expect(karaokeRefusal(s, 'skip', 'singer', false)).toBeNull();
    for (const a of ['pause', 'volume', 'seek', 'stop', 'voldown', 'volup', 'queue']) expect(karaokeRefusal(s, a, 'listener', false), a).toBeNull();
    expect(karaokeRefusal(null, 'back', 'x', false)).toBeNull(); // no karaoke: music as usual
  });
});

describe('votes', () => {
  const voting = () => {
    const s = session({ phase: 'voting' });
    s.vote = { singer: entry('singer'), votes: new Map(), endsAt: Date.now() + 20_000 };
    return s;
  };

  it('one vote per member in the voice channel, never for yourself, only while open', () => {
    const s = voting();
    expect(castVote(s, 'singer', true, 'fire')).toBe('self');
    expect(castVote(s, 'outsider', false, 'fire')).toBe('not-listening');
    expect(castVote(s, 'v1', true, 'fire')).toBe('ok');
    expect(castVote(s, 'v1', true, 'clap')).toBe('already');
    expect(castVote(s, 'v2', true, 'grimace', s.vote!.endsAt + 1)).toBe('closed');
    expect(castVote(s, 'v2', true, 'clap')).toBe('ok');
    expect(closeVote(s)).toMatchObject({ points: 5, votes: 2 });
    expect(castVote(s, 'v3', true, 'fire')).toBe('closed');
  });

  it('points add up on the scoreboard: most points first', () => {
    const s = voting();
    castVote(s, 'v1', true, 'grimace');
    closeVote(s);
    s.phase = 'voting';
    s.vote = { singer: entry('star'), votes: new Map([['v1', 'fire'], ['v2', 'fire']]), endsAt: Date.now() + 1000 };
    closeVote(s);
    expect(scoreboard(s).map((x) => [x.userId, x.points, x.songs])).toEqual([['star', 6, 1], ['singer', 1, 1]]);
  });
});

describe('XP for singing: 3+ listening, whole songs, 3 a day', () => {
  it('only whole songs with at least 3 people in the channel', () => {
    expect(earnsXp(true, 3)).toBe(true);
    expect(earnsXp(true, 2)).toBe(false);
    expect(earnsXp(false, 10)).toBe(false);
  });

  it('caps at 3 rewarded songs per member per server per UTC day; the record expires when the day ends', async () => {
    const day = new Date('2026-12-04T10:00:00Z');
    for (let i = 0; i < 3; i++) expect(await awardKaraokeXp('g1', 'u1', 1, day)).not.toBeUndefined();
    expect(await awardKaraokeXp('g1', 'u1', 1, day)).toBeUndefined();
    expect((await MemberLevel.findOne({ guildId: 'g1', userId: 'u1' }).lean())!.xp).toBe(3 * karaokeRules.xp);
    // Another server, and the next day, count separately
    expect(await awardKaraokeXp('g2', 'u1', 1, day)).not.toBeUndefined();
    expect(await awardKaraokeXp('g1', 'u1', 1, new Date('2026-12-05T00:00:01Z'))).not.toBeUndefined();
    const rec = await KaraokeReward.findOne({ guildId: 'g1', userId: 'u1', day: '2026-12-04' }).lean();
    expect(rec).toMatchObject({ count: 3, expiresAt: new Date('2026-12-05T00:00:00.000Z') });
    expect(Object.keys(rec!).sort()).toEqual(['_id', 'count', 'day', 'expiresAt', 'guildId', 'userId']); // nothing else about the user
    const indexes = await KaraokeReward.collection.indexes();
    expect(indexes.find((i) => i.key.expiresAt)?.expireAfterSeconds).toBe(0);
    expect(rewardDay(new Date('2026-12-31T23:59:59Z'))).toEqual({ day: '2026-12-31', expiresAt: new Date('2027-01-01T00:00:00.000Z') });
  });

  it('data requests: export and delete', async () => {
    await awardKaraokeXp('g1', 'u9', 1, new Date('2026-12-04T10:00:00Z'));
    expect(await exportKaraokeRewards('u9')).toEqual([{ guildId: 'g1', day: '2026-12-04', count: 1 }]);
    expect(await deleteKaraokeRewards('user', 'u9')).toBe(1);
    expect(await exportKaraokeRewards('u9')).toEqual([]);
  });
});

describe('backing tracks (titles from real YouTube Music searches, 2026-12-04)', () => {
  const s = (title: string, author: string, sec: number) => ({ title, author, duration: sec * 1000 });
  const shape = s('Shape of You', 'Ed Sheeran', 233.712);
  const lights = s('Blinding Lights', 'The Weeknd', 200.04);
  const at = (song: typeof shape, delta: number) => song.duration + delta * 1000;

  it('karaoke labels\' uploads that name the artist, within ±3 s', () => {
    expect(isBackingFor(shape, { title: 'Shape of You (Originally Performed by Ed Sheeran) [Karaoke Version]', author: "Singer's Edge Karaoke", duration: at(shape, -2) })).toBe(true);
    expect(isBackingFor(lights, { title: 'Blinding Lights (Instrumental)', author: 'The Weeknd', duration: at(lights, 3) })).toBe(true);
    expect(isBackingFor(lights, { title: 'Blinding Lights (Karaoke Version) [Originally Performed by The Weeknd]', author: 'Twelve Tone Karaoke', duration: at(lights, 0) })).toBe(true);
    expect(isBackingFor(shape, { title: 'Ed Sheeran - Shape of You (Karaoke)', author: 'Sing King', duration: at(shape, 1) })).toBe(true);
  });

  it('not: the artist unnamed, too long or short, another song, the original, or still with vocals', () => {
    expect(isBackingFor(shape, { title: 'Shape of You (Instrumental Version)', author: 'Starlite Karaoke', duration: at(shape, -1) })).toBe(false);
    expect(isBackingFor(shape, { title: 'Shape of You (Karaoke Version Originally Performed by Ed Sheeran)', author: 'Greg Diamonds', duration: at(shape, -19) })).toBe(false);
    expect(isBackingFor(lights, { title: 'Out of Time (Instrumental)', author: 'The Weeknd', duration: at(lights, 1) })).toBe(false);
    expect(isBackingFor(lights, { title: 'Blinding Lights', author: 'The Weeknd', duration: at(lights, 0) })).toBe(false);
    expect(isBackingFor(lights, { title: 'Blinding Lights (made popular by The Weeknd) [vocal version] [Karaoke]', author: 'Party Tyme', duration: at(lights, 2) })).toBe(false);
  });
});

describe('vocal filter', () => {
  const fakePlayer = () => {
    const fm = { filters: { karaoke: false }, toggleKaraoke: vi.fn(async function (this: { filters: { karaoke: boolean } }) { fm.filters.karaoke = !fm.filters.karaoke; return fm; }) };
    return { filterManager: fm } as unknown as Player & { filterManager: typeof fm };
  };

  it('on for the original with vocals reduced; off for original vocals or a backing track', async () => {
    const s = session({ current: entry('a') });
    expect(wantsFilter(s)).toBe(true);
    const p = fakePlayer();
    await applyVocals(s, p);
    expect(p.filterManager.toggleKaraoke).toHaveBeenCalledWith(1, 1, 220, 100);
    expect(p.filterManager.filters.karaoke).toBe(true);
    await applyVocals(s, p); // already on: nothing sent
    expect(p.filterManager.toggleKaraoke).toHaveBeenCalledTimes(1);
    s.vocals = 'original';
    await applyVocals(s, p);
    expect(p.filterManager.filters.karaoke).toBe(false);
    s.vocals = 'reduced';
    s.current = entry('b', 'X', { backing: true });
    expect(wantsFilter(s)).toBe(false);
  });

  it('KARAOKE_FILTER overrides the values (capped); a bad one falls back to the defaults', () => {
    expect(filterValues(undefined)).toEqual({ level: 1, monoLevel: 1, filterBand: 220, filterWidth: 100 });
    expect(filterValues('1.5, 0.8, 180, 120')).toEqual({ level: 1.5, monoLevel: 0.8, filterBand: 180, filterWidth: 120 });
    expect(filterValues('9,9,9999,9999')).toEqual({ level: 2, monoLevel: 2, filterBand: 2000, filterWidth: 1000 });
    expect(filterValues('1,2,x,4')).toEqual({ level: 1, monoLevel: 1, filterBand: 220, filterWidth: 100 });
  });
});

describe('lyrics on the panel', () => {
  const lines = [{ timeMs: 1000, text: 'one' }, { timeMs: 3000, text: 'two' }, { timeMs: 5000, text: 'three' }, { timeMs: 7000, text: 'four' }];

  it('the line at a position, the current one bold and the next two', () => {
    expect(lineAt(lines, 0)).toBe(-1);
    expect(lineAt(lines, 3000)).toBe(1);
    expect(lineAt(lines, 99_000)).toBe(3);
    const s = session({ lyrics: lines });
    expect(lyricLines(s, 1)).toBe('**two**\nthree\nfour');
    expect(lyricLines(s, 3)).toBe('**four**');
    expect(lyricLines(session({ lyricsOff: true }), 0)).toBe('-# Lyrics are off right now.');
    expect(lyricLines(session(), 0)).toMatch(/No synced lyrics/);
  });

  it('the panel: singer and song while singing, vote buttons while voting, Big screen link', () => {
    const s = session({ phase: 'singing', current: entry('a', 'Bohemian Rhapsody'), lyrics: lines });
    signUp(s, entry('b'));
    const json = JSON.stringify(karaokePanel(s, { line: 0 }).components);
    expect(json).toContain('Bohemian Rhapsody');
    expect(json).toContain('sung by <@a>');
    expect(json).toContain('**one**');
    expect(json).toContain('Name b');
    expect(json).toContain('/dashboard/g1#karaoke');
    s.phase = 'voting';
    s.vote = { singer: s.current!, votes: new Map(), endsAt: Date.now() + 1 };
    s.current = null;
    const voteJson = JSON.stringify(karaokePanel(s).components);
    for (const v of ['ko:*:vote:fire', 'ko:*:vote:clap', 'ko:*:vote:grimace']) expect(voteJson).toContain(v);
  });
});

describe('ending, the dashboard, the command', () => {
  beforeEach(() => endSession('g1'));

  it('End karaoke removes the session; the dashboard shows karaoke only while it\'s on (names, no IDs)', async () => {
    const s = session({ phase: 'singing', current: entry('a', 'Song A') });
    signUp(s, entry('b'));
    startSession(s);
    expect(karaokeView('g1')).toEqual({
      phase: 'singing', singer: 'Name a', song: { title: 'Song A', author: 'A' }, next: [{ name: 'Name b', title: 'Song of b' }],
      lineCount: 1, vocals: 'reduced', lyricsOff: false, scoreboard: [],
    });
    expect(JSON.stringify(karaokeView('g1'))).not.toMatch(/"(a|b)"|userId/);
    await endKaraoke('g1', 'Ended.');
    expect(karaokeSession('g1')).toBeNull();
    expect(karaokeView('g1')).toBeNull();
  });

  it('singer tracks are tagged, so End karaoke stops only theirs', () => {
    expect(isKaraokeTrack({ userData: { karaoke: 'a' } })).toBe(true);
    expect(isKaraokeTrack(track('x'))).toBe(false);
  });

  it('/karaoke is a music command for everyone', () => {
    const cmd = getCommandList().find((c) => c.data.name === 'karaoke')!;
    expect(cmd.category).toBe('music');
    expect(cmd.data.toJSON().default_member_permissions ?? null).toBeNull();
  });
});
