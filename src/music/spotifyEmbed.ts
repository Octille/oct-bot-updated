import type { SongInfo } from './sources';

/**
 * Spotify playlists and albums, read from Spotify's public embed page (open.spotify.com/embed/…).
 * Since 2026 Spotify's Web API won't let our app read playlist items (401, needs a user login) or
 * batch-look-up an album's tracks (403), and LavaSrc's anonymous web-player token is broken. The
 * embed page needs no login and lists the tracks (up to 100 for a playlist) with title, artists,
 * length and link, including Spotify-made playlists like Today's Top Hits.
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

/** The collection from an embed page's HTML (its __NEXT_DATA__ JSON). Throws SpotifyUnreadable when it isn't there. */
export function parseEmbedPage(html: string): SpotifyCollection {
  const m = /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/.exec(html);
  if (!m) throw new SpotifyUnreadable('no embed data');
  let entity: { name?: string; title?: string; trackList?: EmbedTrack[] } | undefined;
  try {
    entity = JSON.parse(m[1]!)?.props?.pageProps?.state?.data?.entity;
  } catch {
    throw new SpotifyUnreadable('bad embed data');
  }
  if (!entity?.trackList) throw new SpotifyUnreadable('no track list');
  const tracks = entity.trackList
    .filter((t) => t.isPlayable !== false && t.title && t.subtitle && /^spotify:track:/.test(t.uri ?? ''))
    .map((t) => ({
      title: t.title!,
      // Artists are joined with ", "
      author: t.subtitle!.replace(/ /g, ' '),
      duration: t.duration ?? 0,
      uri: `https://open.spotify.com/track/${t.uri!.slice('spotify:track:'.length)}`,
    }));
  return { name: entity.name ?? entity.title ?? 'Spotify', tracks };
}

/** Loads a playlist or album. Throws SpotifyUnreadable for private, removed or region-blocked ones. */
export async function fetchSpotifyCollection(kind: SpotifyKind, id: string, fetcher: typeof fetch = fetch): Promise<SpotifyCollection> {
  const res = await fetcher(`https://open.spotify.com/embed/${kind}/${id}`, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; OctBot)', 'Accept-Language': 'en' },
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) throw new SpotifyUnreadable(`HTTP ${res.status}`);
  return parseEmbedPage(await res.text());
}
