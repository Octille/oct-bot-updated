import { fillArtwork } from './lazy';
import { cachedMusicOptions, musicOptions } from './musicSettings';
import { skipVotes } from './voteSkip';
import { karaokeRefusal, karaokeSession, scoreboard } from './karaoke';
import { PermissionFlagsBits, type Client, type Guild, type GuildMember, type User } from 'discord.js';
import type { Player, Track } from 'lavalink-client';
import { z } from 'zod';
import { musicRules } from '../content/music';
import { UserError } from '../lib/errors';
import { isTtsTrack, modeOf } from '../tts/state';
import { back, clearQueue, cycleLoop, dedupe, duplicatePositions, jumpTo, moveTrack, playNow, removeAt, replay, setVolume, shuffle, skipAs, stop, togglePause } from './actions';
import { recentHistory } from './history';
import { lavalink, leaveCheck, listenerIdsFor, nodeReady, postMusicNote, refreshPanel, voiceCheck } from './manager';
import { escapeTitle, formatTime } from './panel';
import { enqueue, NotOriginalError, resolveQuery } from './play';
import { suggest } from './suggest';

/**
 * The web dashboard's music page (website docs/ARCHITECTURE.md): what's playing, and the same
 * controls as the player buttons, with the same rule. You control it when you're in OctBot's voice
 * channel (members with Manage Channels can from anywhere, like the buttons); Stop follows /leave.
 * Every action is posted in the music's text channel, like the slash commands.
 */

/** Refused because of who's asking (not in the voice channel, not allowed to stop): the API answers 403. */
export class MusicForbidden extends Error {}

export const musicActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('pause') }),
  z.object({ type: z.literal('back') }),
  z.object({ type: z.literal('skip') }),
  z.object({ type: z.literal('shuffle') }),
  z.object({ type: z.literal('clear') }),
  z.object({ type: z.literal('stop') }),
  z.object({ type: z.literal('seek'), ms: z.number().int().min(0) }),
  z.object({ type: z.literal('loop'), mode: z.enum(['off', 'track', 'queue']) }),
  z.object({ type: z.literal('volume'), value: z.number().int().min(0).max(musicRules.maxVolume) }),
  /** Queue positions are 1-based, like /music. */
  z.object({ type: z.literal('jump'), position: z.number().int().min(1) }),
  /** Plays that queued song now and keeps the ones above it (jump drops them). */
  z.object({ type: z.literal('playnow'), position: z.number().int().min(1) }),
  z.object({ type: z.literal('remove'), position: z.number().int().min(1) }),
  z.object({ type: z.literal('move'), from: z.number().int().min(1), to: z.number().int().min(1) }),
  /** `next`: to the front of the queue (playlists in order), like /music playnext. */
  z.object({ type: z.literal('add'), query: z.string().trim().min(1).max(300), next: z.boolean().optional() }),
  z.object({ type: z.literal('replay') }),
  z.object({ type: z.literal('dedupe') }),
  /** From "Recently played", 0 = the newest. */
  z.object({ type: z.literal('requeue'), index: z.number().int().min(0).max(musicRules.historySize) }),
]);
export type MusicAction = z.infer<typeof musicActionSchema>;

/** The queue sent to the page (the rest is counted, not listed: it's polled every few seconds). */
const QUEUE_SHOWN = 100;

function requesterName(client: Client, track: Track): string | null {
  const r = track.requester as { id?: string; username?: string; globalName?: string | null } | undefined;
  if (!r?.id) return null;
  const u = client.users.cache.get(r.id);
  return u?.globalName ?? u?.username ?? r.globalName ?? r.username ?? null;
}

function trackView(client: Client, t: Track) {
  return {
    title: t.info.title,
    author: t.info.author,
    durationMs: t.info.isStream ? null : t.info.duration,
    artworkUrl: t.info.artworkUrl ?? null,
    addedBy: requesterName(client, t),
    source: t.info.sourceName ?? null,
  };
}

/** The player for this server, unless it's absent or in TTS mode (TTS clips are never shown as music). */
function musicPlayer(guildId: string): Player | undefined {
  const p = lavalink()?.getPlayer(guildId);
  return p && modeOf(p) !== 'tts' ? p : undefined;
}

/** What the music page shows, for `member` (null: we couldn't check, so read-only). */
export function musicState(client: Client, guild: Guild, member: GuildMember | null) {
  // Read once in the background, so the next poll has this server's options
  void musicOptions(guild.id).catch(() => undefined);
  const player = musicPlayer(guild.id);
  const raw = lavalink()?.getPlayer(guild.id);
  const current = player?.queue.current && !isTtsTrack(player.queue.current) ? player.queue.current : null;
  const channelId = player?.voiceChannelId ?? null;
  const control = member ? voiceCheck(member, player) : 'Sign in again.';
  const stopProblem = member && player ? leaveCheck(client, member, player) : 'Nothing to stop.';
  const tracks = player?.queue.tracks ?? [];
  return {
    available: nodeReady(),
    ttsMode: !!raw && modeOf(raw) === 'tts',
    playing: !!current,
    channel: channelId ? { id: channelId, name: guild.channels.cache.get(channelId)?.name ?? 'voice' } : null,
    canControl: !!current && !control,
    /** Why not (shown as the yellow note): "Join #Chill Lounge to control the music". */
    controlNote: current && control ? control.replace(/<#(\d+)>/g, (_, id: string) => `#${guild.channels.cache.get(id)?.name ?? 'voice'}`) : null,
    canStop: !!current && !stopProblem,
    now: current ? trackView(client, current) : null,
    positionMs: current ? player!.position : 0,
    paused: !!player?.paused,
    loop: (player?.repeatMode ?? 'off') as 'off' | 'track' | 'queue',
    volume: player?.volume ?? musicRules.defaultVolume,
    queue: tracks.slice(0, QUEUE_SHOWN).map((t) => trackView(client, t as Track)),
    queueCount: tracks.length,
    queueMs: tracks.reduce((n, t) => n + (t.info.isStream ? 0 : (t.info.duration ?? 0)), 0),
    maxQueue: musicRules.maxQueue,
    history: recentHistory(guild.id).filter((t) => !isTtsTrack(t)).map((t) => trackView(client, t)),
    karaoke: karaokeView(guild.id),
    /** This server's opt-in music options (music/musicSettings.ts), and a vote skip going on for this song. */
    autoplay: cachedMusicOptions(guild.id).autoplay,
    voteSkip: cachedMusicOptions(guild.id).voteSkip,
    skipVotes: current ? skipVotes(guild.id, current.encoded) : null,
    /** What "Remove duplicates" would remove, over the whole queue (not just the rows sent). */
    duplicates: current || tracks.length ? duplicatePositions(current, tracks).length : 0,
    at: Date.now(),
  };
}

/** Karaoke (music/karaoke.ts), for the music page's "Big screen": null when it isn't on. Names only, no IDs. */
export function karaokeView(guildId: string) {
  const k = karaokeSession(guildId);
  if (!k) return null;
  return {
    phase: k.phase,
    singer: k.current?.name ?? k.vote?.singer.name ?? null,
    song: k.current ? { title: k.current.song.title, author: k.current.song.author } : null,
    next: k.line.slice(0, 3).map((e) => ({ name: e.name, title: e.song.title })),
    lineCount: k.line.length,
    vocals: k.vocals,
    lyricsOff: k.lyricsOff,
    scoreboard: scoreboard(k).slice(0, 5).map((x) => ({ name: x.name, points: x.points, songs: x.songs })),
  };
}

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1).replace(/\.$/, '');

/**
 * Runs one action for `member`, posts it in the music channel ("<user> skipped X from the dashboard")
 * and returns that line for the page's toast. UserError: refused by a rule; MusicForbidden: not allowed.
 */
export async function musicAction(client: Client, guild: Guild, member: GuildMember, user: User, action: MusicAction): Promise<string> {
  if (!nodeReady()) throw new UserError('Music is unavailable right now. Try again in a minute.');
  const raw = lavalink()?.getPlayer(guild.id);
  if (raw && modeOf(raw) === 'tts') throw new UserError("OctBot is in TTS mode. Switch it to music with /play in Discord.");
  const p = musicPlayer(guild.id);
  if (!p?.connected) throw new UserError("OctBot isn't playing music here. Start it with /play in Discord.");
  // The player buttons' rule, checked live; Stop makes the bot leave, so it follows /leave
  const problem = action.type === 'stop' ? leaveCheck(client, member, p) : voiceCheck(member, p);
  if (problem) throw new MusicForbidden(problem.replace(/<#(\d+)>/g, (_, id: string) => `#${guild.channels.cache.get(id)?.name ?? 'voice'}`));
  // Karaoke: the line decides what plays; skip moves on to the next singer (music/karaoke.ts)
  const karaokeNo = karaokeRefusal(karaokeSession(guild.id), action.type, member.id, !!member.permissions?.has(PermissionFlagsBits.ManageChannels));
  if (karaokeNo) throw new UserError(karaokeNo);
  if (!p.queue.current && action.type !== 'add' && action.type !== 'requeue' && action.type !== 'clear') throw new UserError('Nothing is playing.');

  let did: string;
  switch (action.type) {
    case 'pause': did = lower(await togglePause(p)); break;
    case 'skip': {
      const r = await skipAs(p, { id: member.id, manageChannels: !!member.permissions?.has(PermissionFlagsBits.ManageChannels) }, listenerIdsFor(client, p));
      did = r.voted ? lower(r.text).replace(/^you already/, 'already') : lower(r.text);
      break;
    }
    case 'back': did = lower(await back(p)); break;
    case 'shuffle': did = lower(await shuffle(p)); break;
    case 'loop': did = lower(await cycleLoop(p, action.mode)); break;
    case 'volume': did = `set the volume to ${(await setVolume(p, action.value)).replace(/\D+/g, '')}%`; break;
    case 'seek': {
      const t = p.queue.current!;
      if (!t.info.isSeekable || t.info.isStream) throw new UserError("You can't seek in this track (it's a live stream).");
      if (action.ms > t.info.duration) throw new UserError(`Pick a time between 0:00 and ${formatTime(t.info.duration)}.`);
      await p.seek(action.ms);
      did = `jumped to ${formatTime(action.ms)}`;
      break;
    }
    // The same actions as /music (music/actions.ts)
    case 'jump': did = lower(await jumpTo(p, action.position)).replace(/^playing (.*) now$/, 'played $1 now'); break;
    case 'remove': did = `${lower(await removeAt(p, action.position))} from the queue`; break;
    case 'move': did = lower(await moveTrack(p, action.from, action.to)); break;
    case 'playnow': did = lower(await playNow(p, action.position)).replace(/^playing (.*) now$/, 'played $1 now'); break;
    case 'clear': did = lower(await clearQueue(p)); break;
    case 'replay': did = lower(await replay(p)); break;
    case 'dedupe': did = lower(await dedupe(p)); break;
    case 'add': {
      let found;
      try {
        found = await resolveQuery(p, action.query, user);
      } catch (err) {
        // No original anywhere: the dashboard has no "pick a version" buttons, so name them instead
        if (err instanceof NotOriginalError) {
          const names = err.choices.map((c) => `"${c.track.info.title}"`).join(', ');
          throw new UserError(`Couldn't find the original of ${err.songLabel.replace(/\*\*/g, '')}.${names ? ` Closest versions: ${names}. Use /play in Discord to pick one, or try another search.` : ' Try another search.'}`);
        }
        throw err;
      }
      await enqueue(p, found, { next: action.next });
      const first = found.tracks[0]!;
      const missing = found.skipped ? ` (${found.skipped} song${found.skipped === 1 ? '' : 's'} couldn't be found)` : '';
      const where = action.next && p.queue.tracks.length > found.tracks.length ? ' to play next' : '';
      did = found.tracks.length > 1 ? `added ${found.tracks.length} tracks${found.name ? ` from **${escapeTitle(found.name)}**` : ''}${where}${missing}` : `added **${escapeTitle(first.info.title)}**${where}`;
      // The same note as /play (e.g. Spotify's 100-song limit)
      if (found.note) did += `. ${found.note.replace(/\.$/, '')}`;
      break;
    }
    case 'requeue': {
      const t = recentHistory(guild.id).filter((x) => !isTtsTrack(x))[action.index];
      if (!t) throw new UserError('That song isn\'t in the history any more.');
      await enqueue(p, { tracks: [t] });
      did = `queued **${escapeTitle(t.info.title)}** again`;
      break;
    }
    case 'stop':
      await stop(p);
      did = 'stopped the music';
      break;
  }
  const line = `<@${member.id}> ${did} from the dashboard.`;
  await postMusicNote(client, p, line);
  if (action.type !== 'stop') void refreshPanel(client, p).catch(() => undefined);
  // The page shows names, not mentions
  return line.replace(`<@${member.id}>`, member.displayName).replace(/\*\*/g, '');
}

/** The queue past the rows musicState sends: `limit` tracks (at most 100) from `offset` (0 = #1). Positions stay absolute. */
export function musicQueuePage(client: Client, guild: Guild, offset: number, limit: number) {
  const tracks = musicPlayer(guild.id)?.queue.tracks ?? [];
  const from = Math.max(0, offset);
  const page = tracks.slice(from, from + Math.min(QUEUE_SHOWN, Math.max(1, limit)));
  // Covers for the waiting songs someone is looking at (lookAhead only does the first 100); the page asks again for them
  void fillArtwork(page).catch(() => {});
  return { total: tracks.length, offset: from, tracks: page.map((t) => trackView(client, t as Track)) };
}

/** For the server picker: the song and voice channel, or null when nothing (or only TTS) is playing. */
export function nowPlayingSummary(guild: Guild): { title: string; channel: string } | null {
  const p = musicPlayer(guild.id);
  const t = p?.queue.current;
  if (!t || isTtsTrack(t)) return null;
  return { title: t.info.title, channel: guild.channels.cache.get(p!.voiceChannelId ?? '')?.name ?? 'voice' };
}

/** "Add a song" suggestions as you type: the same as /play's autocomplete, at most 4. */
export async function musicSearch(query: string): Promise<{ label: string; value: string }[]> {
  return (await suggest(query)).slice(0, 4).map((c) => ({ label: c.name, value: c.value }));
}
