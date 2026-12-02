import { coreTitle, isPreviewOnly, normalize, type SongInfo } from './sources';

/**
 * Strict matching: is this upload the song itself (not a remix, a different song, or another
 * artist)? Used for every song /play and the dashboard resolve (music/resolve.ts). A candidate must:
 * - name one of the song's artists (any listed artist, in its uploader or title);
 * - have the same title (credits and release tags aside; titles like "F.N" count, single letters and all);
 * - be within ±7 s of the song's length, when both lengths are known;
 * - not be a version nobody asked for (remix, sped up, live, cover…), unless the request says so.
 * When nothing passes, the caller offers the closest versions instead of playing one silently.
 */
export const strictRules = {
  toleranceMs: 7_000,
  /** Closest versions offered when the original isn't found. */
  maxChoices: 3,
} as const;

/** Versions that only count when asked for (checked on the raw title: normalize() drops "clean"). */
const VERSION_WORDS = ['remix', 'demix', 'sped up', 'speed up', 'slowed', 'reverb', 'nightcore', '8d', 'live', 'cover', 'karaoke', 'instrumental', 'acapella', 'a cappella', 'acappella', 'extended', 'clean', 'edit'] as const;
const versionRe = (w: string) => new RegExp(`(^|[^a-z0-9])${w.replace(/ /g, '[\\s-]?')}([^a-z0-9]|$)`, 'i');
const VERSION_RES = VERSION_WORDS.map((w) => [w, versionRe(w)] as const);

/** Version words in a text ("F.N (DEMIX)" → ["demix"]). */
export function versionsIn(text: string): string[] {
  const t = text.toLowerCase();
  return VERSION_RES.filter(([, re]) => re.test(t)).map(([w]) => w);
}

/** Every listed artist: "A, B & C", "A x B", "A feat. B", "A with B". */
export function artistsOf(author: string): string[] {
  return author.split(/,|&| x | and | with | feat\.? | ft\.? | featuring /i).map((a) => a.trim()).filter(Boolean);
}

const compact = (s: string) => normalize(s).replace(/\s/g, '');
/** Title words, single letters included ("F.N" → f, n). */
const tokens = (s: string) => new Set(normalize(s).split(' ').filter(Boolean));
function covered(a: Set<string>, b: Set<string>): number {
  if (!a.size) return 0;
  let hit = 0;
  for (const w of a) if (b.has(w)) hit++;
  return hit / a.size;
}

export type Rejection = 'artist' | 'title' | 'duration' | 'version' | 'preview';

/** Why a candidate isn't the song, or null when it is. `asked`: what the user typed (and the song's own title). */
export function rejection(song: SongInfo, c: SongInfo & { identifier?: string }, asked = ''): Rejection | null {
  if (isPreviewOnly({ info: { identifier: c.identifier } })) return 'preview';
  const wanted = new Set([...versionsIn(asked), ...versionsIn(song.title)]);
  if (versionsIn(c.title).some((v) => !wanted.has(v))) return 'version';
  const artists = artistsOf(song.author).map(compact).filter((a) => a.length >= 2);
  const hay = compact(`${c.author} ${c.title}`);
  if (!artists.some((a) => hay.includes(a))) return 'artist';
  if (song.duration > 0 && c.duration > 0 && Math.abs(song.duration - c.duration) > strictRules.toleranceMs) return 'duration';
  if (!sameTitle(song, c, asked)) return 'title';
  return null;
}

/**
 * Same title: the upload's title (credits, release tags and the artist's name taken out, as in
 * "Lil Tjay - F.N (Official Audio)") is the song's title. Compared letter for letter without spaces
 * and punctuation, or by words both ways ("Alone" isn't "Alone, Pt. II").
 */
function sameTitle(song: SongInfo, c: SongInfo, asked: string): boolean {
  // Version words were already checked (rejection): an allowed "Remix" doesn't make it another title
  const strip = (title: string) => VERSION_RES.reduce((acc, [, re]) => acc.replace(new RegExp(re.source, 'gi'), ' '), title);
  const want = compact(strip(coreTitle(song.title, asked)));
  let have = compact(strip(coreTitle(c.title, asked)));
  for (const a of artistsOf(song.author).map(compact).filter((x) => x.length >= 2)) {
    if (have !== a && have.startsWith(a)) have = have.slice(a.length);
  }
  if (want && have === want) return true;
  const w = tokens(strip(coreTitle(song.title, asked)));
  const h = tokens(strip(coreTitle(c.title, asked)));
  for (const a of artistsOf(song.author)) for (const x of tokens(a)) if (!w.has(x)) h.delete(x);
  return covered(w, h) >= 0.75 && covered(h, w) >= 0.75;
}

/** YouTube uploads that aren't the plain song (music videos have intros and skits). */
const VIDEOISH = /official (music )?video|music video|\(video\)|\[video\]|lyric video|visuali[sz]er|\bmv\b/i;

/** The best candidate that is the song (official audio first, then the closest length), or null. */
export function strictPick<T extends { info: SongInfo & { identifier?: string } }>(song: SongInfo, candidates: readonly T[], asked = ''): T | null {
  const ok = candidates.map((t, i) => ({ t, i })).filter(({ t }) => rejection(song, t.info, asked) === null);
  const diff = (t: T) => (song.duration > 0 && t.info.duration > 0 ? Math.abs(song.duration - t.info.duration) : 0);
  ok.sort((a, b) => Number(VIDEOISH.test(a.t.info.title)) - Number(VIDEOISH.test(b.t.info.title))
    || Number(/ - topic$/i.test(b.t.info.author)) - Number(/ - topic$/i.test(a.t.info.author))
    || diff(a.t) - diff(b.t) || a.i - b.i);
  return ok[0]?.t ?? null;
}

/**
 * The closest versions when the original isn't there: uploads naming one of the artists and sharing
 * the title's words (a remix, a live take…), best first, at most `max`. Never offered silently: the
 * user picks one.
 */
export function closestVersions<T extends { info: SongInfo & { identifier?: string } }>(song: SongInfo, candidates: readonly T[], max: number = strictRules.maxChoices): T[] {
  const artists = artistsOf(song.author).map(compact).filter((a) => a.length >= 2);
  const want = tokens(coreTitle(song.title));
  const seen = new Set<string>();
  return candidates
    .filter((t) => !isPreviewOnly({ info: { identifier: t.info.identifier } }))
    .map((t, i) => {
      const namesArtist = artists.some((a) => compact(`${t.info.author} ${t.info.title}`).includes(a));
      const titleHit = covered(want, tokens(t.info.title)) || (compact(t.info.title).includes(compact(coreTitle(song.title))) ? 1 : 0);
      const near = song.duration > 0 && t.info.duration > 0 ? Math.max(0, 1 - Math.abs(song.duration - t.info.duration) / 60_000) : 0;
      return { t, i, ok: namesArtist && titleHit >= 0.75, score: titleHit + 0.3 * near - i * 0.001 };
    })
    .filter((x) => x.ok)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.t)
    .filter((t) => {
      const key = `${compact(t.info.title)}|${compact(t.info.author)}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, max);
}
