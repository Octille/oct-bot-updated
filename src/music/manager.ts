import { LavalinkManager, type Player, type Track } from 'lavalink-client';
import { ChannelType, DiscordAPIError, PermissionFlagsBits, RESTJSONErrorCodes, type Client, type GuildMember, type SendableChannels } from 'discord.js';
import { env } from '../config/env';
import { logError, logInfo } from '../lib/logger';
import { musicRules } from '../content/music';
import { escapeTitle, nowPlayingPanel, panelState, type PanelPayload, type PanelState } from './panel';
import { clearHistory, recordStart } from './history';
import { artRules, fillArtwork, prefetch } from './lazy';
import { editBudget, planMusicTick } from './editBudget';
import { wireKaraoke } from './karaokeLive';
import { clearVotes, recountVotes, skipVotes } from './voteSkip';
import { autoplayNext } from './autoplay';
import { buildSnapshot, deleteSnapshot, scheduleSave, setSnapshotSource } from './snapshot';
import { useSavedSession, wireRestore } from './restore';
import { musicOptions } from './musicSettings';
import { findSong, matchData, type Searcher } from './resolve';
import { isYouTube, noteYouTubeError } from './youtube';
import { book as voiceStatusBook, clearLeftover, clearNowPlaying, looksLikeOurs, showNowPlaying, showStatus, ttsStatusText } from './voiceStatus';
import { isTtsTrack, modeOf } from '../tts/state';
import { noteUse } from '../services/commandStats';

/**
 * Music (Lavalink). One manager per process. If Lavalink isn't reachable the rest of the bot works;
 * music commands just say it's unavailable.
 */
let manager: LavalinkManager | null = null;

export function lavalink(): LavalinkManager | null {
  return manager;
}

/** The current now-playing panel per guild (the old one loses its buttons). `state` is kept for the ended view. */
/** `restored`: the panel from before a restart (music/restore.ts): its song starting again edits it instead of posting a new one. */
interface LivePanel { channelId: string; messageId: string; track: Track; state: PanelState; lastEdit: number; newer: number; restored?: boolean }
const panels = new Map<string, LivePanel>();

/**
 * Shutting down (index.ts) or rebuilding a player after a restart (music/restore.ts): its destroy is
 * quiet (no "Stopped." panel, voice status left as it is, snapshot kept). `holdAll` covers every guild.
 */
let holdAll = false;
const quietGuilds = new Set<string>();
export function holdPlayers(): void {
  holdAll = true;
}
export const quietDestroy = (guildId: string) => quietGuilds.add(guildId);
const isQuiet = (guildId: string) => holdAll || quietGuilds.has(guildId);

/** A player was destroyed: tidy up (panel, status, snapshot), unless it's a restart or a rebuild. */
export function onPlayerDestroy(client: Client, player: Player): void {
  // A restart or a rebuild: leave the panel, status and snapshot as they are
  if (isQuiet(player.guildId)) {
    quietGuilds.delete(player.guildId);
    panels.delete(player.guildId);
    panelQueue.delete(player.guildId);
    return;
  }
  void deleteSnapshot(player.guildId);
  void clearNowPlaying(client, player.guildId);
  clearLeave(player.guildId);
  clearHistory(player.guildId);
  errorNotes.delete(player.guildId);
  panelQueue.delete(player.guildId);
  clearVotes(player.guildId);
  void retirePanel(client, player.guildId, 'Stopped.').catch(() => undefined);
}

/** The live panel's message (for snapshots). */
export function panelRef(guildId: string): { channelId: string; messageId: string } | null {
  const p = panels.get(guildId);
  return p ? { channelId: p.channelId, messageId: p.messageId } : null;
}

/** Takes over the panel from before a restart: it keeps updating, and the song starting again edits it. */
export function adoptPanel(player: Player, ref: { channelId: string; messageId: string }, track: Track): void {
  panels.set(player.guildId, { ...ref, track, state: panelState(player), lastEdit: Date.now(), newer: 0, restored: true });
}

/** A snapshot of the player, for music/snapshot.ts (undefined: no player). */
function snapshotOf(guildId: string) {
  const p = manager?.getPlayer(guildId);
  return p ? buildSnapshot(p, panelRef(guildId)) : undefined;
}
/** Guilds with a panel edit in flight (the ticker never stacks edits). */
const editing = new Set<string>();
/** Last track-error notice per guild (at most one a minute). */
const errorNotes = new Map<string, number>();
/** Panel posts per guild run one after another, so fast skips can't leave two live panels. */
const panelQueue = new Map<string, Promise<void>>();

/** Pending "leave when alone / idle" timers per guild. */
const leaveTimers = new Map<string, NodeJS.Timeout>();

function nodeOptions() {
  return { id: 'main', host: env.LAVALINK_HOST, port: env.LAVALINK_PORT, authorization: env.LAVALINK_PASSWORD, retryAmount: 20, retryDelay: 5_000 };
}

/** The client, for notes from background work (lookAhead). */
let botClient: Client | null = null;

/** Songs dropped while matching ahead, per guild, posted as one note a little later. */
const droppedSongs = new Map<string, { count: number; timer: NodeJS.Timeout }>();

/**
 * Matches the next waiting playlist songs (music/lazy.ts). Songs with no original are dropped; that's
 * posted in the music channel once, a little later, with how many.
 */
export function lookAhead(player: Player): void {
  // Covers for the next waiting Spotify songs (the dashboard lists 100), in the background
  void fillArtwork(player.queue.tracks.slice(0, artRules.max)).catch(() => {});
  void prefetch(player).then((dropped) => {
    if (!dropped || !botClient) return;
    const d = droppedSongs.get(player.guildId);
    if (d) return void (d.count += dropped);
    const client = botClient;
    const timer = setTimeout(() => {
      const n = droppedSongs.get(player.guildId)?.count ?? dropped;
      droppedSongs.delete(player.guildId);
      const p = lavalink()?.getPlayer(player.guildId);
      if (p) void postMusicNote(client, p, `-# ${n} song${n === 1 ? '' : 's'} from the playlist couldn't be found (no original on any source) and ${n === 1 ? 'was' : 'were'} skipped.`);
    }, 60_000);
    timer.unref();
    droppedSongs.set(player.guildId, { count: dropped, timer });
  }).catch((err: unknown) => logError('music look-ahead', err));
}

/** Every queue change saves the snapshot a moment later (the library wants a class with these methods). */
class SaveOnQueueChange {
  tracksAdd(guildId: string): void {
    scheduleSave(guildId);
  }
  tracksRemoved(guildId: string): void {
    scheduleSave(guildId);
  }
  shuffled(guildId: string): void {
    scheduleSave(guildId);
  }
}

export function createLavalink(client: Client): void {
  botClient = client;
  manager = new LavalinkManager({
    nodes: [nodeOptions()],
    sendToShard: (guildId, payload) => client.guilds.cache.get(guildId)?.shard?.send(payload),
    client: { id: env.CLIENT_ID },
    autoSkip: true,
    // A waiting playlist song reached before it was matched and has no original: play the next one
    autoSkipOnResolveError: true,
    queueOptions: {
      maxPreviousTracks: musicRules.historySize,
      // Every queue change saves the snapshot (music/snapshot.ts), a couple of seconds later
      queueChangesWatcher: new SaveOnQueueChange(),
    },
    playerOptions: { defaultSearchPlatform: 'scsearch', volumeDecrementer: 1, onDisconnect: { autoReconnect: false, destroyPlayer: true }, onEmptyQueue: { destroyAfterMs: musicRules.idleLeaveMs, autoPlayFunction: (player, track) => autoplayNext(client, player, track as Track | null, { listeners: listenersFor(client, player) ?? 0, note: (text) => postMusicNote(client, player, text) }) },
      // A few broken tracks in a playlist shouldn't kill the player
      maxErrorsPerTime: { threshold: 60_000, maxAmount: musicRules.maxErrorsPerMinute } },
  });

  client.on('raw', (d) => {
    manager?.sendRawData(d);
    voiceStatusBook.onRaw(d);
    // The bot joined (or was moved to) a channel: fix a stale status of ours there
    const vs = d.t === 'VOICE_STATE_UPDATE' ? (d.d as { guild_id?: string; channel_id?: string | null; user_id?: string }) : null;
    if (vs?.guild_id && vs.channel_id && vs.user_id === client.user?.id) void onBotJoined(client, vs.guild_id, vs.channel_id);
  });

  manager.nodeManager.on('connect', (node) => logInfo('music', `Lavalink node "${node.id}" connected`));
  manager.nodeManager.on('error', (node, err) => logError(`lavalink ${node.id}`, err));
  manager.nodeManager.on('disconnect', (node, reason) => {
    logInfo('music', `Lavalink node "${node.id}" disconnected (${reason?.reason ?? 'unknown'})`);
    // Players on a dead node go silent: end them cleanly and say why
    for (const player of [...(manager?.players.values() ?? [])]) {
      if (player.node?.id !== node.id) continue;
      void textChannel(client, player)?.send('Lost the connection to the music server. Use `/play` again in a moment.').catch(() => undefined);
      void player.destroy('node disconnected').catch(() => undefined);
    }
  });
  // After all reconnect attempts the library removes the node; add it back so music recovers without a restart
  manager.nodeManager.on('destroy', (node) => {
    logInfo('music', `Lavalink node "${node.id}" gave up reconnecting; trying again in a minute`);
    setTimeout(() => {
      try {
        const fresh = manager?.nodeManager.createNode(nodeOptions());
        fresh?.connect();
      } catch (err) {
        logError('lavalink re-add', err);
      }
    }, 60_000);
  });

  // TTS clips (tts/mode.ts) are not music: no panel, history, status or error notes for them
  manager.on('trackStart', (player, track) => {
    if (isTtsTrack(track)) return;
    noteUse('music.track', { userId: (track?.requester as { id?: string } | undefined)?.id, guildId: player.guildId });
    if (track) recordStart(player.guildId, track, player.repeatMode === 'track');
    clearVotes(player.guildId);
    scheduleSave(player.guildId);
    // The panel shows "autoplay" from the cached option (music/musicSettings.ts): read it now
    void musicOptions(player.guildId).catch(() => undefined);
    // Karaoke has its own panel and voice status (music/karaokeLive.ts)
    if (modeOf(player) === 'karaoke') return;
    lookAhead(player);
    if (track && player.voiceChannelId) void showNowPlaying(client, player.guildId, player.voiceChannelId, track as Track);
    const prev = panelQueue.get(player.guildId) ?? Promise.resolve();
    const next = prev.then(() => postPanel(client, player, track)).catch((err) => logError('music panel', err));
    panelQueue.set(player.guildId, next);
  });
  manager.on('trackError', (player, track, payload) => {
    if (isTtsTrack(track)) return;
    const message = payload.exception?.message ?? 'unknown error';
    // YouTube failed (blocked, sign-in wall, cipher change…): play the same song from SoundCloud instead, quietly
    if (track && isYouTube(track as Track)) {
      void playFromSoundCloud(client, player, track as Track, message).catch((err) => logError('music fallback', err));
      return;
    }
    noteSkipped(client, player, track, message);
  });
  // Not seen so far, but log it so a stalled stream shows up in the error channel
  manager.on('trackStuck', (player, track, payload) => {
    if (isTtsTrack(track)) return;
    // Which song isn't logged (docs/PRIVACY.md), only its source
    logError('music stuck', new Error(`A ${track?.info.sourceName ?? 'unknown'} track got stuck for ${payload.thresholdMs} ms in ${player.guildId}`));
  });
  manager.on('playerQueueEmptyEnd', (player) => {
    if (modeOf(player) === 'tts') return;
    void textChannel(client, player)?.send(`Left ${musicRules.idleLeaveMs / 60_000} minutes after the queue ended.`).catch(() => undefined);
  });
  manager.on('queueEnd', (player, track) => {
    if (isTtsTrack(track) || modeOf(player) !== 'music') return;
    void clearNowPlaying(client, player.guildId);
    void retirePanel(client, player.guildId, 'The queue has finished.').catch(() => undefined);
  });
  manager.on('playerDestroy', (player) => onPlayerDestroy(client, player));

  setInterval(() => refreshTick(client), musicRules.panelRefreshMs).unref();
  wireKaraoke(client, manager);
  setSnapshotSource(snapshotOf);
  wireRestore(client, manager);
}

/**
 * The bot joined a voice channel. A status of ours left there (the bot was disconnected by hand, so it
 * couldn't clear it, or a restart) shows the current song instead, or is cleared when nothing plays.
 */
export async function onBotJoined(client: Client, guildId: string, channelId: string): Promise<void> {
  if (!looksLikeOurs(voiceStatusBook.current.get(channelId))) return;
  const player = manager?.getPlayer(guildId);
  // Karaoke sets its own status (music/karaokeLive.ts)
  if (player && modeOf(player) === 'karaoke') return;
  // TTS mode: its status, never a clip's
  if (player && modeOf(player) === 'tts') return showStatus(client, guildId, channelId, ttsStatusText());
  const current = player?.queue.current;
  if (current && !isTtsTrack(current)) return showNowPlaying(client, guildId, channelId, current as Track);
  await clearLeftover(client, channelId);
  // /play joins first and starts the song a moment later: if it started while clearing, show it
  const later = manager?.getPlayer(guildId);
  if (later && modeOf(later) === 'tts') return showStatus(client, guildId, channelId, ttsStatusText());
  if (later?.queue.current && !isTtsTrack(later.queue.current)) await showNowPlaying(client, guildId, channelId, later.queue.current as Track);
}

/** Tells the channel a track was skipped (at most once a minute per server). */
function noteSkipped(client: Client, player: Player, track: { info: { title?: string } } | null | undefined, reason?: string): void {
  const last = errorNotes.get(player.guildId) ?? 0;
  if (Date.now() - last < 60_000) return;
  errorNotes.set(player.guildId, Date.now());
  void textChannel(client, player)?.send(`Couldn't play **${escapeTitle(track?.info.title ?? 'a track')}**${reason ? ` (${reason})` : ''}. Skipping.`).catch(() => undefined);
}

/**
 * A YouTube track failed to play: note it (repeated failures or a block switch YouTube off for a
 * while, see youtube.ts), then find the same song on SoundCloud and put it next in the queue.
 * Lavalink's track-end moves the queue on, so it plays straight after; if the queue already ended, start it.
 */
async function playFromSoundCloud(client: Client, player: Player, track: Track, message: string): Promise<void> {
  noteYouTubeError(`${message} (${track.info.identifier})`);
  const match = matchData(track);
  const song = match?.song ?? { title: track.info.title, author: track.info.author, duration: track.info.duration ?? 0 };
  const search: Searcher = async (query, source) => {
    try {
      const res = await player.search({ query, source: source as 'scsearch' }, track.requester);
      if (res.loadType === 'error') return { tracks: [], failure: 'source' };
      return { tracks: res.tracks as Track[], failure: null };
    } catch {
      return { tracks: [], failure: 'client' };
    }
  };
  const found = await findSong(search, song, match?.link, { youtube: false });
  if (manager?.getPlayer(player.guildId) !== player) return; // stopped meanwhile
  if (!found || found === 'client') {
    noteSkipped(client, player, track);
    return;
  }
  await player.queue.add(found.track, 0);
  if (!player.queue.current && !player.playing) await player.play();
}

export async function initLavalink(client: Client<true>): Promise<void> {
  if (!manager) return;
  try {
    // Resume the last Lavalink session if there is one: players kept playing meanwhile (music/restore.ts)
    await useSavedSession(manager);
    await manager.init({ id: client.user.id, username: client.user.username });
  } catch (err) {
    logError('lavalink init', err);
  }
  // The first sweep waits: players from before a restart are being rebuilt meanwhile (music/restore.ts)
  setTimeout(() => sweepVoice(client), 45_000).unref();
  setInterval(() => sweepVoice(client), 60_000).unref();
}

export function nodeReady(): boolean {
  return !!manager && [...manager.nodeManager.nodes.values()].some((n) => n.connected);
}

function textChannel(client: Client, player: Player): SendableChannels | null {
  const ch = player.textChannelId ? client.channels.cache.get(player.textChannelId) : null;
  return ch?.isSendable() ? ch : null;
}

/** Channels music was started from (/play) per server, with when: the dashboard's setup check lists the ones OctBot can't post in. In memory. */
const musicChannels = new Map<string, Map<string, number>>();
export function noteMusicChannel(guildId: string, channelId: string, now = Date.now()): void {
  const m = musicChannels.get(guildId) ?? new Map<string, number>();
  m.set(channelId, now);
  musicChannels.set(guildId, m);
}
/** Channels music was started from in the last `days` days. */
export function recentMusicChannels(guildId: string, days = 7, now = Date.now()): string[] {
  return [...(musicChannels.get(guildId) ?? [])].filter(([, at]) => now - at < days * 86_400_000).map(([id]) => id);
}

/** Posts a line in the channel the music was started from (e.g. what someone did on the web dashboard). Never pings. */
/** A line in the music channel from background work (no client at hand). */
export async function noteInMusicChannel(player: Player, text: string): Promise<void> {
  if (botClient) await postMusicNote(botClient, player, text);
}

export async function postMusicNote(client: Client, player: Player, text: string): Promise<void> {
  await textChannel(client, player)?.send({ content: text, allowedMentions: { parse: [] } }).catch(() => undefined);
}

/** Discord refused the channel (no access, or no permission to post there). */
const refused = (err: unknown) => err instanceof DiscordAPIError && ([RESTJSONErrorCodes.MissingAccess, RESTJSONErrorCodes.MissingPermissions] as number[]).includes(Number(err.code));

/** What OctBot lacks in a channel, for the log (no user data). */
function lacking(client: Client, channelId: string): string {
  const ch = client.channels.cache.get(channelId);
  const me = ch && 'guild' in ch ? ch.guild.members.me : null;
  const perms = ch && me && 'permissionsFor' in ch ? ch.permissionsFor(me) : null;
  if (!perms) return 'unknown permissions';
  const need = [['View Channel', PermissionFlagsBits.ViewChannel], ['Send Messages', PermissionFlagsBits.SendMessages], ['Embed Links', PermissionFlagsBits.EmbedLinks]] as const;
  const missing = need.filter(([, bit]) => !perms.has(bit)).map(([n]) => n);
  return missing.length ? `missing ${missing.join(', ')}` : 'permissions look fine';
}

/**
 * Sends the panel where the music was started (as always). If Discord refuses that channel, the
 * voice channel's own chat gets it instead, so there's still a panel; both are logged with the
 * channel and what OctBot lacks there.
 */
export async function sendPanel(client: Client, player: Player, channel: SendableChannels, payload: PanelPayload) {
  try {
    return await channel.send(payload);
  } catch (err) {
    if (!refused(err)) throw err;
    const kind = 'type' in channel ? ChannelType[channel.type] : '?';
    logError('music panel', new Error(`Discord refused the panel in channel ${channel.id} (${kind}) of ${player.guildId}: ${lacking(client, channel.id)}. Trying the voice channel's chat.`));
    const voice = player.voiceChannelId ? client.channels.cache.get(player.voiceChannelId) : null;
    if (!voice?.isSendable() || voice.id === channel.id) throw err;
    player.textChannelId = voice.id;
    return voice.send(payload);
  }
}

async function postPanel(client: Client, player: Player, track: Track | null): Promise<void> {
  const channel = textChannel(client, player);
  if (!channel || !track) return;
  // Looping the same track: refresh the panel instead of posting a new one each time
  const current = panels.get(player.guildId);
  // The panel from before a restart: the same song starting again edits it
  if (current?.restored && current.track.encoded === track.encoded) {
    current.restored = false;
    return refreshPanel(client, player);
  }
  // (unless chat has buried it: then a fresh one is posted)
  if (current && current.track.encoded === track.encoded && player.repeatMode === 'track' && current.newer < musicRules.panelStaleAfter) return refreshPanel(client, player);
  await retirePanel(client, player.guildId, null);
  const state = panelState(player);
  const msg = await sendPanel(client, player, channel, nowPlayingPanel(state, track));
  // Destroyed while sending: don't keep a live panel for a dead player
  if (!manager?.getPlayer(player.guildId)) {
    await msg.edit(nowPlayingPanel(state, track, 'Stopped.')).catch(() => undefined);
    return;
  }
  panels.set(player.guildId, { channelId: msg.channelId, messageId: msg.id, track, state, lastEdit: Date.now(), newer: 0 });
}

/** Every message in a channel with a live panel counts toward burying it (see musicRules.panelStaleAfter). */
export function notePanelChannelMessage(channelId: string, messageId: string): void {
  for (const p of panels.values()) if (p.channelId === channelId && p.messageId !== messageId) p.newer++;
}

/** The panel message is gone or out of reach: stop tracking it. */
function panelGone(err: unknown): boolean {
  return err instanceof DiscordAPIError && ([RESTJSONErrorCodes.UnknownMessage, RESTJSONErrorCodes.UnknownChannel, RESTJSONErrorCodes.MissingAccess, RESTJSONErrorCodes.MissingPermissions] as number[]).includes(Number(err.code));
}

/** Players whose panel the ticker should move along: playing, not paused, someone listening, panel is this track's. */
function refreshable(client: Client, guildId: string, p: LivePanel): boolean {
  const player = manager?.getPlayer(guildId);
  const track = player?.queue.current;
  if (!player || !track || !player.playing || player.paused || track.info.isStream) return false;
  if (track.encoded !== p.track.encoded || p.newer >= musicRules.panelStaleAfter) return false;
  const voice = player.voiceChannelId ? client.channels.cache.get(player.voiceChannelId) : null;
  return voice?.isVoiceBased() ? voice.members.some((m) => !m.user.bot) : false;
}

/** The guild ids planMusicTick picks (kept for callers and tests). */
export function pickRefreshes(candidates: { guildId: string; lastEdit: number }[], cap: number): string[] {
  return planMusicTick(candidates, cap).map((p) => p.guildId);
}

function refreshTick(client: Client): void {
  const due = planMusicTick([...panels].filter(([g, p]) => !editing.has(g) && refreshable(client, g, p)).map(([guildId, p]) => ({ guildId, lastEdit: p.lastEdit })));
  // The shared budget (music/editBudget.ts): karaoke panels only get the time after these edits
  editBudget.noteMusicTick(Date.now(), due.length);
  // Spread the edits over the tick instead of sending them all at once
  for (const { guildId, at } of due) {
    setTimeout(() => {
      const player = manager?.getPlayer(guildId);
      if (player) void refreshPanel(client, player).catch((err) => logError('music panel refresh', err));
    }, at).unref();
  }
}

/** Refreshes the current panel in place (after pause, loop, volume…, and every 15s while playing). */
export async function refreshPanel(client: Client, player: Player): Promise<void> {
  const p = panels.get(player.guildId);
  const track = player.queue.current;
  // Every panel refresh (button presses, and every 15 s while playing) also saves the snapshot
  scheduleSave(player.guildId);
  if (!p || !track || editing.has(player.guildId)) return;
  const ch = client.channels.cache.get(p.channelId);
  if (!ch?.isTextBased()) {
    panels.delete(player.guildId);
    return;
  }
  editing.add(player.guildId);
  try {
    p.state = panelState(player);
    p.track = track;
    p.lastEdit = Date.now();
    await ch.messages.edit(p.messageId, nowPlayingPanel(p.state, track));
  } catch (err) {
    if (panelGone(err)) panels.delete(player.guildId);
  } finally {
    editing.delete(player.guildId);
  }
}

/** Marks a panel edited by a button press (interaction.update), so the ticker doesn't redo it right away. */
export function notePanelEdited(player: Player): void {
  scheduleSave(player.guildId);
  const p = panels.get(player.guildId);
  if (p && player.queue.current) Object.assign(p, { state: panelState(player), track: player.queue.current, lastEdit: Date.now() });
}

/** Whether this message is the guild's current panel. */
export function isCurrentPanel(guildId: string, messageId: string): boolean {
  return panels.get(guildId)?.messageId === messageId;
}

/** Ends the panel: buttons removed, the note shown in place of the progress line. */
async function retirePanel(client: Client, guildId: string, note: string | null): Promise<void> {
  const p = panels.get(guildId);
  if (!p) return;
  panels.delete(guildId);
  const ch = client.channels.cache.get(p.channelId);
  if (!ch?.isTextBased()) return;
  await ch.messages.edit(p.messageId, nowPlayingPanel(p.state, p.track, note ?? 'Finished.')).catch(() => undefined);
}

export function clearLeave(guildId: string): void {
  const t = leaveTimers.get(guildId);
  if (t) clearTimeout(t);
  leaveTimers.delete(guildId);
}

/**
 * Switching to TTS mode: the music stops (queue cleared, panel ended with `note`) but the bot stays.
 * The caller sets TTS mode first, so the stop's queue-end isn't treated as the music finishing.
 */
export async function endMusic(client: Client, player: Player, note: string): Promise<void> {
  clearLeave(player.guildId);
  clearHistory(player.guildId);
  await retirePanel(client, player.guildId, note).catch(() => undefined);
  if (player.queue.current || player.queue.tracks.length) await player.stopPlaying(true, false).catch(() => undefined);
}

/** Creates the server's player, remembering who started the music (they may always use /leave). */
export function startPlayer(m: LavalinkManager, guildId: string, voiceChannelId: string, textChannelId: string, userId: string): Player {
  const player = m.createPlayer({ guildId, voiceChannelId, textChannelId, selfDeaf: true, volume: musicRules.defaultVolume });
  player.setData('startedBy', userId);
  return player;
}

/** Who may make the bot leave: whoever started the music, someone alone with the bot, or members with Manage Channels. */
export function leaveBlocker(o: { userId: string; startedBy: string | undefined; manageChannels: boolean; inBotChannel: boolean; listeners: number; tts?: boolean; action?: string }): string | null {
  if (o.manageChannels || o.userId === o.startedBy) return null;
  if (o.inBotChannel && o.listeners <= 1) return null;
  return `Only the person who started ${o.tts ? 'TTS mode' : 'the music'}, someone alone with me, or a member with Manage Channels can ${o.action ?? 'make me leave'}.`;
}

/**
 * The /leave rule for a member and the server's player: null when they may stop the music and make the
 * bot leave. The same rule covers switching modes (`action`, e.g. "switch me to music").
 */
export function leaveCheck(client: Client, member: GuildMember, player: Player, action?: string): string | null {
  return leaveBlocker({
    tts: modeOf(player) === 'tts',
    action,
    userId: member.id,
    startedBy: player.getData<string>('startedBy'),
    manageChannels: member.permissions.has(PermissionFlagsBits.ManageChannels),
    inBotChannel: !!player.voiceChannelId && member.voice.channelId === player.voiceChannelId,
    listeners: listenersFor(client, player) ?? 0,
  });
}

/** A voice state as far as listeners go: who, where, and whether it's a bot (null when unknown). */
export interface VoiceSeat { id: string; channelId: string | null; bot: boolean | null }

/**
 * People listening in a voice channel: everyone in it except OctBot and other bots. Counted from voice
 * states, which Discord always sends (GuildVoiceStates), not the member cache, which stays sparse
 * without the Server Members intent. Someone whose bot flag is unknown counts as a listener.
 */
export function countListeners(seats: Iterable<VoiceSeat>, channelId: string, botId: string): number {
  let n = 0;
  for (const s of seats) if (s.channelId === channelId && s.id !== botId && s.bot !== true) n++;
  return n;
}

function seatsOf(client: Client, guildId: string): VoiceSeat[] {
  const guild = client.guilds.cache.get(guildId);
  if (!guild) return [];
  return [...guild.voiceStates.cache.values()].map((vs) => ({
    id: vs.id, channelId: vs.channelId, bot: vs.member?.user.bot ?? client.users.cache.get(vs.id)?.bot ?? null,
  }));
}

/** Who is listening in the bot's channel (IDs, bots aside): vote skip counts only these (music/voteSkip.ts). */
export function listenerIdsFor(client: Client, player: Player): Set<string> {
  const ids = new Set<string>();
  if (!player.voiceChannelId || !client.user) return ids;
  for (const s of seatsOf(client, player.guildId)) if (s.channelId === player.voiceChannelId && s.id !== client.user.id && s.bot !== true) ids.add(s.id);
  return ids;
}

/** Listeners in the bot's channel for this player (null when the player isn't in a channel). */
export function listenersFor(client: Client, player: Player): number | null {
  if (!player.voiceChannelId || !client.user) return null;
  return countListeners(seatsOf(client, player.guildId), player.voiceChannelId, client.user.id);
}

/** Stops, clears the queue and disconnects, with a short note in the music channel. */
/**
 * Players already leaving: their own leave is a voice change too, which runs checkAlone again before
 * the player is gone, so without this the note was posted twice.
 */
const leaving = new Set<Player>();

export async function leaveWithNote(client: Client, player: Player, note: string, reason: string): Promise<void> {
  if (leaving.has(player)) return;
  leaving.add(player);
  try {
    clearLeave(player.guildId);
    void textChannel(client, player)?.send(note).catch(() => undefined);
    await player.destroy(reason).catch(() => undefined);
  } finally {
    leaving.delete(player);
  }
}

/** On any voice change in the server: leave straight away once nobody is listening any more. */
export function checkAlone(client: Client, guildId: string): void {
  const player = manager?.getPlayer(guildId);
  if (!player?.connected) return;
  if (listenersFor(client, player) === 0) return void leaveWithNote(client, player, 'Left because everyone left the voice channel.', 'alone');
  // Someone joined or left: a vote skip counts only the people still here (the Skip badge follows)
  const before = skipVotes(guildId, player.queue.current?.encoded);
  if (!before) return;
  const after = recountVotes(guildId, player.queue.current?.encoded, listenerIdsFor(client, player));
  if (after?.votes !== before.votes || after?.needed !== before.needed) void refreshPanel(client, player).catch(() => undefined);
}

/** After /join (nothing queued yet): leave if nothing has started playing within the idle time. */
export function scheduleIdleLeave(client: Client, guildId: string): void {
  clearLeave(guildId);
  leaveTimers.set(guildId, setTimeout(() => {
    leaveTimers.delete(guildId);
    const p = manager?.getPlayer(guildId);
    if (p && !p.queue.current && modeOf(p) !== 'tts') void leaveWithNote(client, p, `Left after ${musicRules.idleLeaveMs / 60_000} minutes with nothing playing.`, 'idle');
  }, musicRules.idleLeaveMs));
}

/**
 * Once a minute (and at startup): leave voice channels the bot sits in without a player (left over
 * from a restart: Discord keeps the bot in the channel, but its player and timers are gone), and
 * channels where nobody is listening any more (a missed voice event).
 */
export function sweepVoice(client: Client<true>): void {
  for (const guild of client.guilds.cache.values()) {
    const player = manager?.getPlayer(guild.id);
    const mine = guild.voiceStates.cache.get(client.user.id);
    if (mine?.channelId && !player) {
      logInfo('music', `leaving a voice channel with no player in ${guild.id} (left over from a restart)`);
      const leave = () => guild.shard.send({ op: 4, d: { guild_id: guild.id, channel_id: null, self_mute: false, self_deaf: false } });
      void clearLeftover(client, mine.channelId).finally(leave);
    } else if (player?.connected && listenersFor(client, player) === 0) {
      void leaveWithNote(client, player, 'Left because everyone left the voice channel.', 'alone');
    }
  }
}

/**
 * The member must be in a voice channel, and in the bot's channel if it's already playing.
 * Members with Manage Channels can control playback from anywhere (to stop abuse).
 */
export function voiceCheck(member: GuildMember, player: Player | undefined, allowModerators = true): string | null {
  if (allowModerators && player?.voiceChannelId && member.permissions.has(PermissionFlagsBits.ManageChannels)) return null;
  const channel = member.voice.channel;
  if (!channel) return 'Join a voice channel first.';
  if (player?.voiceChannelId && player.voiceChannelId !== channel.id) return `I'm playing in <#${player.voiceChannelId}>. Join that channel to control the music.`;
  return null;
}
