import type { Client, Guild, User } from 'discord.js';
import type { LavalinkManager, LavalinkNode, LavalinkPlayer, Player, Track } from 'lavalink-client';
import { logError, logInfo } from '../lib/logger';
import { setMode } from '../tts/state';
import { restoreHistory } from './history';
import { karaokeSession } from './karaoke';
import { adoptKaraoke, applyVocals } from './karaokeLive';
import { pendingTrack } from './lazy';
import { adoptPanel, quietDestroy } from './manager';
import { search } from './play';
import type { Searcher } from './resolve';
import {
  deleteSnapshot, loadKaraoke, readSnapshot, readSnapshots, resumeAt, saveNow, saveSessionId, savedSessionId, type SavedTrack, type Snapshot,
} from './snapshot';

/**
 * Music through restarts:
 * - Bot restarts: Lavalink keeps each player playing for `resumeTimeoutSeconds` (session resuming). The
 *   new process connects with the saved session ID, Lavalink hands back its players, and each is
 *   rebuilt here from Lavalink's data (track, position, volume, filters) plus its snapshot (queue,
 *   history, panel, karaoke), then rejoins voice with the new Discord session.
 * - Lavalink restarts (or a session that couldn't resume): each player is rebuilt from its snapshot,
 *   the song played again from where it was. Only where people are still in the voice channel;
 *   otherwise the snapshot is dropped.
 */
/** Lavalink keeps a dropped session's players this long. In seconds: Lavalink's unit (lavalink-client passes it through as is). */
export const restoreRules = { resumeTimeoutSeconds: 120, keepSessionMs: 5 * 60_000 } as const;

/**
 * Keeps the saved session ID fresh while Lavalink is connected (its record expires like a snapshot,
 * an hour after the last save): without this it lapsed an hour after Lavalink connected, and later bot
 * restarts couldn't resume. A new session (Lavalink restarted) simply replaces it.
 */
export async function keepSessionAlive(manager: Pick<LavalinkManager, 'nodeManager'>): Promise<void> {
  for (const node of manager.nodeManager.nodes.values()) {
    if (node.connected && node.sessionId) await saveSessionId(node.sessionId).catch((err: unknown) => logError('lavalink session', err));
  }
}

/** People (not bots) in a voice channel. */
export function humansIn(guild: Guild | undefined, channelId: string): number {
  const ch = guild?.channels.cache.get(channelId);
  return ch?.isVoiceBased() ? ch.members.filter((m) => !m.user.bot).size : 0;
}

/** Whether a snapshot should come back: the server and channel are there, with people in it. */
export const shouldRestore = (guild: Guild | undefined, s: Pick<Snapshot, 'voiceChannelId'>) => !!guild && humansIn(guild, s.voiceChannelId) > 0;

async function requesterFor(client: Client, manager: LavalinkManager, id: string | null | undefined): Promise<unknown> {
  if (!id) return undefined;
  const user = client.users.cache.get(id) ?? await client.users.fetch(id).catch(() => null);
  return manager.utils.getTransformedRequester(user ?? ({ id } as User));
}

/** A saved queue entry back as a track, or as a waiting song again. */
async function trackFrom(client: Client, manager: LavalinkManager, player: Player, t: SavedTrack): Promise<Track | null> {
  const requester = await requesterFor(client, manager, t.requesterId);
  if (t.pending) {
    const find: Searcher = (q, source) => search(player, q, client.user!, source);
    return pendingTrack({ info: { title: t.info.title, author: t.info.author, duration: t.info.duration }, link: t.pending.link }, requester, find, t.pending.sourceName) as unknown as Track;
  }
  if (!t.encoded) return null;
  try {
    const track = manager.utils.buildTrack({ encoded: t.encoded, info: t.info, pluginInfo: {}, userData: t.userData ?? {} } as never, requester as never);
    track.userData = (t.userData ?? {}) as Track['userData'];
    return track;
  } catch {
    return null;
  }
}

/** The parts every rebuilt player gets back: mode, who started it, loop, history, queue, karaoke. */
async function applySnapshot(client: Client, manager: LavalinkManager, player: Player, s: Snapshot): Promise<void> {
  setMode(player, s.mode);
  if (s.startedBy) player.setData('startedBy', s.startedBy);
  player.repeatMode = s.repeatMode;
  const tracks = (await Promise.all(s.tracks.map((t) => trackFrom(client, manager, player, t)))).filter((t): t is Track => !!t);
  if (tracks.length) await player.queue.add(tracks);
  const history = (await Promise.all(s.history.map((t) => trackFrom(client, manager, player, t)))).filter((t): t is Track => !!t);
  restoreHistory(player.guildId, null, history);
  if (s.mode === 'karaoke' && s.karaoke) {
    const byKey = new Map<SavedTrack, Track>();
    for (const e of [...s.karaoke.line, ...(s.karaoke.current ? [s.karaoke.current] : [])]) {
      const t = await trackFrom(client, manager, player, e.track);
      if (t) byKey.set(e.track, t);
    }
    const session = loadKaraoke(player.guildId, s.karaoke, (t) => byKey.get(t) ?? ({ info: t.info, encoded: t.encoded } as Track));
    adoptKaraoke(client, session);
  }
}

function newPlayer(manager: LavalinkManager, s: Snapshot, node?: LavalinkNode): Player {
  return manager.createPlayer({ guildId: s.guildId, voiceChannelId: s.voiceChannelId, textChannelId: s.textChannelId ?? undefined, selfDeaf: true, volume: s.volume, ...(node ? { node: node.id } : {}) });
}

/** Lavalink still had these players (the bot restarted): rebuild each around its running track. */
export async function resumePlayers(client: Client, manager: LavalinkManager, node: LavalinkNode, players: LavalinkPlayer[]): Promise<Set<string>> {
  const done = new Set<string>();
  for (const lp of players) {
    try {
      const s = await readSnapshot(lp.guildId);
      const guild = client.guilds.cache.get(lp.guildId);
      if (!s || !shouldRestore(guild, s)) {
        // Nobody to play for (or nothing saved): end it on Lavalink, quietly
        await node.destroyPlayer(lp.guildId).catch(() => undefined);
        if (s) await deleteSnapshot(lp.guildId);
        continue;
      }
      const player = newPlayer(manager, s, node);
      await applySnapshot(client, manager, player, s);
      if (lp.track) {
        const requester = await requesterFor(client, manager, s.current?.requesterId);
        const track = manager.utils.buildTrack(lp.track, requester as never);
        if (s.current && s.current.encoded === lp.track.encoded) track.userData = (s.current.userData ?? {}) as Track['userData'];
        player.queue.current = track;
        player.playing = true;
        player.paused = lp.paused;
        player.lastPosition = lp.state.position;
        player.lastPositionChange = Date.now();
        player.filterManager.data = lp.filters as never;
        player.filterManager.filters.karaoke = !!(lp.filters as { karaoke?: unknown }).karaoke;
        if (s.panel) adoptPanel(player, s.panel, track);
      }
      // The new Discord session joins the channel; Lavalink gets the new voice details and plays on
      await player.connect();
      done.add(lp.guildId);
      if (!lp.track && s.current) await playFromSnapshot(client, manager, player, s);
      logInfo('music', `resumed the player in ${lp.guildId}${lp.track ? ' (still playing)' : ''}`);
    } catch (err) {
      logError('music resume', err);
    }
  }
  return done;
}

/** Plays the saved song again from where it was (the panel from before is edited, not reposted). */
async function playFromSnapshot(client: Client, manager: LavalinkManager, player: Player, s: Snapshot): Promise<void> {
  if (!s.current) return;
  const track = await trackFrom(client, manager, player, s.current);
  if (!track) return;
  if (s.panel) adoptPanel(player, s.panel, track);
  await player.play({ clientTrack: track, position: resumeAt(s), paused: s.paused });
}

/** Rebuilds the players Lavalink doesn't have, from their snapshots. `skip`: guilds already resumed. */
export async function restoreFromSnapshots(client: Client, manager: LavalinkManager, skip: Set<string> = new Set()): Promise<void> {
  let snaps: Snapshot[];
  try {
    snaps = await readSnapshots();
  } catch (err) {
    return logError('music restore', err);
  }
  for (const s of snaps) {
    if (skip.has(s.guildId)) continue;
    try {
      const guild = client.guilds.cache.get(s.guildId);
      if (!shouldRestore(guild, s)) {
        await deleteSnapshot(s.guildId);
        continue;
      }
      // A player left over in memory (Lavalink restarted under it): replaced quietly
      const stale = manager.getPlayer(s.guildId);
      if (stale) {
        quietDestroy(s.guildId);
        await stale.destroy('rebuilding', true).catch(() => undefined);
      }
      const player = newPlayer(manager, s);
      await applySnapshot(client, manager, player, s);
      await player.connect();
      await playFromSnapshot(client, manager, player, s);
      const k = karaokeSession(s.guildId);
      if (s.mode === 'karaoke' && k) void applyVocals(k, player);
      logInfo('music', `restored the player in ${s.guildId} from its snapshot`);
    } catch (err) {
      logError('music restore', err);
    }
  }
}

let resumedGuilds: Promise<Set<string>> | null = null;

/** Called from manager.createLavalink. */
export function wireRestore(client: Client, manager: LavalinkManager): void {
  // Every new Lavalink session: keep players alive for a while if we drop, and remember it
  manager.nodeManager.on('raw', (node, payload) => {
    const p = payload as { op?: string; sessionId?: string; resumed?: boolean };
    if (p.op !== 'ready' || !p.sessionId) return;
    void saveSessionId(p.sessionId).catch((err: unknown) => logError('lavalink session', err));
    // The library takes the session ID from this message right after us: ask once it has
    setImmediate(() => void node.updateSession(true, restoreRules.resumeTimeoutSeconds).catch((err: unknown) => logError('lavalink session', err)));
    // A fresh session (Lavalink restarted, or the old one expired): rebuild from snapshots. A resumed
    // one is handled in 'resumed' below, then anything it didn't have comes from snapshots.
    if (!p.resumed) void restoreFromSnapshots(client, manager);
  });
  manager.nodeManager.on('resumed', (node, _payload, players) => {
    resumedGuilds = resumePlayers(client, manager, node, Array.isArray(players) ? players : []);
    void resumedGuilds.then((done) => restoreFromSnapshots(client, manager, done));
  });
  setInterval(() => void keepSessionAlive(manager), restoreRules.keepSessionMs).unref();
  // Lavalink went away: save every player now, so they can be rebuilt when it's back
  manager.nodeManager.on('disconnect', () => {
    for (const p of manager.players.values()) void saveNow(p.guildId);
  });
}

/** Before connecting: resume the last Lavalink session if there is one (manager.initLavalink). */
export async function useSavedSession(manager: LavalinkManager): Promise<void> {
  const id = await savedSessionId().catch(() => null);
  if (!id) return;
  for (const node of manager.nodeManager.nodes.values()) node.options.sessionId = id;
}

/** On shutdown (index.ts): every player saved right now. */
export async function saveAllPlayers(manager: LavalinkManager | null): Promise<void> {
  if (!manager) return;
  await Promise.all([...manager.players.values()].map((p) => saveNow(p.guildId)));
}
