import type { Player, Track } from 'lavalink-client';
import { logError } from '../lib/logger';
import { PlayerSnapshot } from '../models/PlayerSnapshot';
import { modeOf } from '../tts/state';
import { historyState } from './history';
import { karaokeSession, newSession, type Entry, type Session } from './karaoke';
import { isPending, pendingInfo } from './lazy';

/**
 * Snapshots of each music player in MongoDB (models/PlayerSnapshot.ts), so music carries on through
 * a restart: when Lavalink still has the player (session resumed), the snapshot fills in what Lavalink
 * doesn't keep (queue, history, panel, karaoke); when it doesn't (Lavalink restarted), the player is
 * rebuilt from the snapshot alone (music/restore.ts).
 *
 * Saved at most every 2 seconds after a change, and on shutdown. Deleted when the music stops or the
 * bot leaves; MongoDB drops any left over an hour after its last save. TTS mode isn't saved (it reads
 * chat live: after a restart it simply ends). No lyrics, messages or searches are stored.
 */
export const snapshotRules = { debounceMs: 2_000, ttlMs: 60 * 60_000 } as const;
export const SESSION_DOC = 'lavalink-session';

/** A queue entry as stored: a real track (its encoded form) or a waiting playlist song (music/lazy.ts). */
export interface SavedTrack {
  encoded?: string;
  info: Track['info'];
  userData?: Record<string, unknown>;
  requesterId?: string | null;
  /** A waiting song: matched again when it comes up. */
  pending?: { link?: string; sourceName: string };
}

export interface SavedEntry { userId: string; name: string; song: Entry['song']; track: SavedTrack; backing: boolean; synced: boolean }
export interface SavedKaraoke {
  textChannelId: string; voiceChannelId: string; starterId: string; messageId: string | null;
  phase: Session['phase']; vocals: Session['vocals']; lyricsOff: boolean;
  line: SavedEntry[]; current: SavedEntry | null; scores: [string, { name: string; points: number; songs: number }][];
}

export interface Snapshot {
  guildId: string;
  voiceChannelId: string;
  textChannelId: string | null;
  mode: 'music' | 'karaoke';
  startedBy: string | null;
  volume: number;
  repeatMode: 'off' | 'track' | 'queue';
  paused: boolean;
  current: SavedTrack | null;
  /** Where the current song was, and when (a restart plays on from there, plus the time since if it was playing). */
  position: number;
  savedAt: number;
  tracks: SavedTrack[];
  history: SavedTrack[];
  panel: { channelId: string; messageId: string } | null;
  karaoke: SavedKaraoke | null;
}

const requesterIdOf = (t: { requester?: unknown }) => (t.requester as { id?: string } | undefined)?.id ?? null;

/** No lyric text or anything bulky: the track's own data only. */
export function saveTrack(t: Track): SavedTrack {
  if (isPending(t)) {
    const p = pendingInfo(t)!;
    return { info: t.info as Track['info'], requesterId: requesterIdOf(t), pending: { link: p.link, sourceName: t.info.sourceName ?? 'spotify' } };
  }
  return { encoded: t.encoded, info: t.info, userData: (t.userData ?? {}) as Record<string, unknown>, requesterId: requesterIdOf(t) };
}

function saveEntry(e: Entry): SavedEntry {
  return { userId: e.userId, name: e.name, song: e.song, track: saveTrack(e.track), backing: e.backing, synced: e.synced };
}

export function saveKaraoke(s: Session): SavedKaraoke {
  return {
    textChannelId: s.textChannelId, voiceChannelId: s.voiceChannelId, starterId: s.starterId, messageId: s.messageId,
    phase: s.phase, vocals: s.vocals, lyricsOff: s.lyricsOff,
    line: s.line.map(saveEntry), current: s.current ? saveEntry(s.current) : null, scores: [...s.scores],
  };
}

/** Rebuilds a karaoke session (a vote in progress becomes the lobby: its 20 seconds are over). */
export function loadKaraoke(guildId: string, k: SavedKaraoke, track: (t: SavedTrack) => Track): Session {
  const s = newSession({ guildId, textChannelId: k.textChannelId, voiceChannelId: k.voiceChannelId, starterId: k.starterId, lyricsOff: k.lyricsOff });
  const entry = (e: SavedEntry): Entry => ({ ...e, track: track(e.track) });
  s.messageId = k.messageId;
  s.vocals = k.vocals;
  s.line = k.line.map(entry);
  s.current = k.phase === 'singing' && k.current ? entry(k.current) : null;
  s.phase = s.current ? 'singing' : 'lobby';
  s.scores = new Map(k.scores);
  return s;
}

/** The player as a snapshot (null for TTS mode or a player with nothing to keep). */
export function buildSnapshot(player: Player, panel: Snapshot['panel'], now = Date.now()): Snapshot | null {
  const mode = modeOf(player);
  if (mode === 'tts' || !player.voiceChannelId) return null;
  const k = karaokeSession(player.guildId);
  const current = player.queue.current as Track | null;
  if (!current && !player.queue.tracks.length && !k) return null;
  const h = historyState(player.guildId);
  return {
    guildId: player.guildId,
    voiceChannelId: player.voiceChannelId,
    textChannelId: player.textChannelId ?? null,
    mode,
    startedBy: player.getData<string>('startedBy') ?? null,
    volume: player.volume,
    repeatMode: player.repeatMode,
    paused: player.paused,
    current: current ? saveTrack(current) : null,
    position: current ? player.position : 0,
    savedAt: now,
    tracks: player.queue.tracks.map((t) => saveTrack(t as Track)),
    // The current song is history's `last`; only what came before is kept
    history: h.past.map(saveTrack),
    panel,
    karaoke: k ? saveKaraoke(k) : null,
  };
}

/** Where to resume the current song: the saved position, plus the time since if it was playing (never past the end). */
export function resumeAt(s: Pick<Snapshot, 'position' | 'savedAt' | 'paused' | 'current'>, now = Date.now()): number {
  const ran = s.paused ? 0 : Math.max(0, now - s.savedAt);
  const end = s.current?.info.duration ?? 0;
  const at = s.position + ran;
  // Too close to the end (or past it): start the song over rather than play a second of it
  return end > 0 && at > end - 5_000 ? 0 : Math.max(0, at);
}

/* ── Storage ──────────────────────────────────────────────────────────────────────────── */

export async function writeSnapshot(s: Snapshot): Promise<void> {
  const now = new Date();
  await PlayerSnapshot.updateOne(
    { _id: s.guildId },
    { $set: { data: s, savedAt: now, expiresAt: new Date(now.getTime() + snapshotRules.ttlMs) } },
    { upsert: true },
  );
}

export async function readSnapshots(): Promise<Snapshot[]> {
  const docs = await PlayerSnapshot.find({ _id: { $ne: SESSION_DOC } }).lean();
  return docs.map((d) => d.data as Snapshot);
}

export async function readSnapshot(guildId: string): Promise<Snapshot | null> {
  const d = await PlayerSnapshot.findById(guildId).lean();
  return (d?.data as Snapshot | undefined) ?? null;
}

export async function deleteSnapshot(guildId: string): Promise<void> {
  cancelSave(guildId);
  await PlayerSnapshot.deleteOne({ _id: guildId }).catch((err: unknown) => logError('player snapshot', err));
}

/** The Lavalink session to resume after a restart (kept as long as a snapshot). */
export async function saveSessionId(sessionId: string): Promise<void> {
  const now = new Date();
  await PlayerSnapshot.updateOne({ _id: SESSION_DOC }, { $set: { data: { sessionId }, savedAt: now, expiresAt: new Date(now.getTime() + snapshotRules.ttlMs) } }, { upsert: true });
}

export async function savedSessionId(): Promise<string | null> {
  const d = await PlayerSnapshot.findById(SESSION_DOC).lean();
  return (d?.data as { sessionId?: string } | undefined)?.sessionId ?? null;
}

/* ── Saving after changes ─────────────────────────────────────────────────────────────── */

const timers = new Map<string, NodeJS.Timeout>();
let source: ((guildId: string) => Snapshot | null | undefined) | null = null;

/** Where snapshots come from (manager.ts: the player and its panel). */
export function setSnapshotSource(fn: (guildId: string) => Snapshot | null | undefined): void {
  source = fn;
}

function cancelSave(guildId: string): void {
  clearTimeout(timers.get(guildId));
  timers.delete(guildId);
}

/** A change happened: save within 2 seconds (several changes, one save). */
export function scheduleSave(guildId: string): void {
  if (timers.has(guildId) || !source) return;
  const t = setTimeout(() => {
    timers.delete(guildId);
    void saveNow(guildId);
  }, snapshotRules.debounceMs);
  t.unref();
  timers.set(guildId, t);
}

/** Saves now (or deletes the snapshot when there's nothing left to keep). */
export async function saveNow(guildId: string): Promise<void> {
  cancelSave(guildId);
  const snap = source?.(guildId);
  if (snap === undefined) return; // no player: nothing to do
  try {
    if (snap) await writeSnapshot(snap);
    else await PlayerSnapshot.deleteOne({ _id: guildId });
  } catch (err) {
    logError('player snapshot', err);
  }
}
