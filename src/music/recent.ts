import type { Track } from 'lavalink-client';
import { choiceName } from './suggest';
import { songOfTrack } from './lyricsView';

/**
 * Each user's last songs from /play, offered when its query box is empty. In memory only (gone when
 * OctBot restarts; unlike the player, it isn't in the restart snapshot, music/snapshot.ts). A song is kept as our own
 * suggestion text ("Title - Artist [m:ss]"), which /play reads back as that exact song.
 */
export const recentRules = { perUser: 10, maxUsers: 5_000 } as const;

type Choice = { name: string; value: string };
const recent = new Map<string, Choice[]>();

/** Remember what a user just played: a song (as suggestion text) or a playlist link. */
export function noteRecent(userId: string, played: { track: Track; playlist?: string; query: string }): void {
  let entry: Choice;
  if (played.playlist) {
    // Playlists and albums come back by their link (when it fits Discord's 100 characters)
    if (!/^https:\/\//i.test(played.query) || played.query.length > 100) return;
    entry = { name: `${played.playlist} (playlist)`.slice(0, 100), value: played.query };
  } else {
    const song = songOfTrack(played.track);
    const text = choiceName({ info: { title: song.title, author: song.author, duration: song.duration } } as Track);
    entry = { name: text, value: text };
  }
  const list = (recent.get(userId) ?? []).filter((c) => c.value.toLowerCase() !== entry.value.toLowerCase());
  recent.delete(userId); // most recently active users last, so the oldest go first when full
  recent.set(userId, [entry, ...list].slice(0, recentRules.perUser));
  while (recent.size > recentRules.maxUsers) recent.delete(recent.keys().next().value!);
}

/** A user's recent songs, newest first. */
export function recentChoices(userId: string): Choice[] {
  return recent.get(userId) ?? [];
}

/** Tests only. */
export function clearRecent(): void {
  recent.clear();
}
