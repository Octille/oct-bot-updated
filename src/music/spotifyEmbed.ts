import { env } from '../config/env';
import type { SongInfo } from './sources';

/**
 * Spotify playlists and albums, read from Spotify's public embed page (open.spotify.com/embed/…).
 * Since 2026 Spotify's Web API won't let our app read playlist items (401, needs a user login) or
 * batch-look-up an album's tracks (403), and LavaSrc's anonymous web-player token is broken. The
 * embed page needs no login and lists the tracks (up to 100 for a playlist) with title, artists,
 * length and link, including Spotify-made playlists like Today's Top Hits.
 *
 * Checked 2026-12-04: since February 2026 the Web API only lists a playlist's songs for playlists the
 * signed-in user owns (403/401 with app keys; Spotify's own playlists are 404), and it no longer says how
 * many songs a playlist has. So playlists stop at the embed page's 100. Albums still work through the
 * Web API (50 per page), which has no such limit; the embed page is their fallback.
 */

export type SpotifyKind = 'playlist' | 'album';
export interface SpotifyCollection { name: string; tracks: (SongInfo & { uri: string })[] }

export class SpotifyUnreadable extends Error {}

/** The playlist or album in a Spotify link (open.spotify.com, with or without /intl-xx, or a spotify: URI); null otherwise. */
export function parseSpotifyCollection(link: string): { kind: SpotifyKind; id: string } | null {
  const m = /^(?:https?:\/\/open\.spotify\.com\/(?:intl-[a-z-]+\/)?|spotify:)(playlist|album)[/:]([A-Za-z0-9]{10,40})/i.exec(link.trim());
  return m ? { kind: m[1]!.toLowerCase() as SpotifyKind, id: m[2]! } : null;
}

interface EmbedTrack { uri?: string; title?: string; subtitle?: string; duration?: number; isPlayable?: boolean }
interface Image { url?: string; width?: number | null }

/** About 300 px wide (Spotify lists 640, 300 and 64), else the first one. */
const pickImage = (images: Image[] | undefined): string | null => {
  const ok = (images ?? []).filter((i) => typeof i.url === 'string' && i.url.startsWith('https://'));
  return (ok.find((i) => i.width && i.width <= 320 && i.width >= 200) ?? ok[0])?.url ?? null;
};

/** The collection from an embed page's HTML (its __NEXT_DATA__ JSON). Throws SpotifyUnreadable when it isn't there. */
export function parseEmbedPage(html: string): SpotifyCollection {
  const m = /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/.exec(html);
  if (!m) throw new SpotifyUnreadable('no embed data');
  let entity: { name?: string; title?: string; type?: string; coverArt?: { sources?: Image[] }; trackList?: EmbedTrack[] } | undefined;
  try {
    entity = JSON.parse(m[1]!)?.props?.pageProps?.state?.data?.entity;
  } catch {
    throw new SpotifyUnreadable('bad embed data');
  }
  if (!entity?.trackList) throw new SpotifyUnreadable('no track list');
  // The embed page has no per-song images: an album's cover is every song's; a playlist's isn't (lazy.ts fills those)
  const albumArt = entity.type === 'album' ? pickImage(entity.coverArt?.sources) : null;
  const tracks = entity.trackList
    .filter((t) => t.isPlayable !== false && t.title && t.subtitle && /^spotify:track:/.test(t.uri ?? ''))
    .map((t) => ({
      title: t.title!,
      // Artists are joined with ", "
      author: t.subtitle!.replace(/ /g, ' '),
      duration: t.duration ?? 0,
      uri: `https://open.spotify.com/track/${t.uri!.slice('spotify:track:'.length)}`,
      ...(albumArt ? { artworkUrl: albumArt } : {}),
    }));
  return { name: entity.name ?? entity.title ?? 'Spotify', tracks };
}

/** The most songs Spotify's embed page lists for a playlist: a playlist this long may have more. */
export const EMBED_PLAYLIST_MAX = 100;

let token: { value: string; until: number } | null = null;

/** An app token (client credentials), cached until shortly before it expires. */
async function appToken(fetcher: typeof fetch): Promise<string | null> {
  if (!env.SPOTIFY_CLIENT_ID || !env.SPOTIFY_CLIENT_SECRET) return null;
  if (token && Date.now() < token.until) return token.value;
  const res = await fetcher('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: `Basic ${Buffer.from(`${env.SPOTIFY_CLIENT_ID}:${env.SPOTIFY_CLIENT_SECRET}`).toString('base64')}` },
    body: 'grant_type=client_credentials',
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) return null;
  const j = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!j.access_token) return null;
  token = { value: j.access_token, until: Date.now() + Math.max(60, (j.expires_in ?? 3600) - 120) * 1000 };
  return token.value;
}

interface ApiTrack { name?: string; uri?: string; duration_ms?: number; is_local?: boolean; artists?: { name?: string }[] }

/** An album through the Web API, every page (50 songs each) up to `max` songs; null when the API can't be used. */
export async function fetchAlbumFromApi(id: string, max: number, fetcher: typeof fetch = fetch): Promise<SpotifyCollection | null> {
  const t = await appToken(fetcher).catch(() => null);
  if (!t) return null;
  const headers = { authorization: `Bearer ${t}` };
  const meta = await fetcher(`https://api.spotify.com/v1/albums/${id}`, { headers, signal: AbortSignal.timeout(8_000) }).catch(() => null);
  if (!meta?.ok) return null;
  const album = (await meta.json()) as { name?: string; images?: Image[]; tracks?: { items?: ApiTrack[]; next?: string | null } };
  const art = pickImage(album.images);
  const items: ApiTrack[] = [...(album.tracks?.items ?? [])];
  let next = album.tracks?.next ?? null;
  while (next && items.length < max) {
    const page = await fetcher(next, { headers, signal: AbortSignal.timeout(8_000) }).catch(() => null);
    if (!page?.ok) break;
    const j = (await page.json()) as { items?: ApiTrack[]; next?: string | null };
    items.push(...(j.items ?? []));
    next = j.next ?? null;
  }
  const tracks = items
    .filter((x) => !x.is_local && x.name && x.artists?.length && /^spotify:track:/.test(x.uri ?? ''))
    .slice(0, max)
    .map((x) => ({ title: x.name!, author: x.artists!.map((a) => a.name).filter(Boolean).join(', '), duration: x.duration_ms ?? 0, uri: `https://open.spotify.com/track/${x.uri!.slice('spotify:track:'.length)}`, ...(art ? { artworkUrl: art } : {}) }));
  return { name: album.name ?? 'Spotify', tracks };
}

/** Tests only. */
export function clearSpotifyToken(): void {
  token = null;
}

/**
 * Loads a playlist or album (albums through the Web API when it works, up to `max` songs). Throws
 * SpotifyUnreadable for private, removed or region-blocked ones.
 */
export async function fetchSpotifyCollection(kind: SpotifyKind, id: string, fetcher: typeof fetch = fetch, max = 500): Promise<SpotifyCollection> {
  if (kind === 'album') {
    const viaApi = await fetchAlbumFromApi(id, max, fetcher).catch(() => null);
    if (viaApi?.tracks.length) return viaApi;
  }
  const res = await fetcher(`https://open.spotify.com/embed/${kind}/${id}`, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; OctBot)', 'Accept-Language': 'en' },
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) throw new SpotifyUnreadable(`HTTP ${res.status}`);
  return parseEmbedPage(await res.text());
}
