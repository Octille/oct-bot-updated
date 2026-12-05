import { ButtonBuilder, ButtonStyle, type Client, type BaseMessageOptions, type Message } from 'discord.js';
import type { Player, Track } from 'lavalink-client';
import { ttsRules, voiceFor, type AnnounceNames, type TtsSpeed } from '../content/tts';
import { previewText } from '../content/ttsVoices';
import { embed } from '../lib/embeds';
import { icon, titleIcon } from '../lib/icons';
import { ANYONE, makeId } from '../lib/customId';
import { logError, logInfo } from '../lib/logger';
import { getGuildSettings } from '../models/GuildSettings';
import { User } from '../models/User';
import { noteUse } from '../services/commandStats';
import { endMusic, lavalink } from '../music/manager';
import { clearNowPlaying, showStatus, ttsStatusText } from '../music/voiceStatus';
import { row } from '../ui/kit';
import { clipIdOf, describeTiming, forgetClip, padWav, sample, storeClip, synthesize, type SpeechTiming } from './engine';
import { ClipQueue, UserLimiter } from './queue';
import { clearEmptyQueueTimer, isTtsTrack, modeOf, setMode } from './state';
import { compilePronunciations, type Pronunciation } from './speech';
import { cleanText, hasIgnoredPrefix, shouldSkip, speechParts, withSpeaker, type Names } from './text';
import { chooseVoice } from './voices';

/**
 * TTS mode (docs/TTS.md): reads chat aloud in the bot's voice channel. Message text is only used to
 * make the clip: it's never stored, logged or passed to an error log, and it's dropped (unread) unless
 * the server is in TTS mode, the channel is allowed and the author is in the bot's voice channel.
 */

/** Whether Discord sends message text (the Message Content intent; set at startup, see framework/intents.ts). */
let messageContent = false;
export function setMessageContentAvailable(on: boolean): void {
  messageContent = on;
}
export function messageContentAvailable(): boolean {
  return messageContent;
}

/**
 * A message on its way: the audio of each part (null = the engine failed or it was dropped), whether it
 * was dropped, and when it was received (for the timing log).
 */
interface Clip { parts: Promise<Buffer | null>[]; cancelled: boolean; timing: SpeechTiming }
const cancel = (clip: Clip | null) => {
  if (clip) clip.cancelled = true;
};

interface GuildTts {
  /** Messages being synthesized or ready, in order. */
  queue: ClipQueue<Clip>;
  /** The message whose parts are being handed to Lavalink (each as soon as it's ready). */
  current: Clip | null;
  /** A message is being read: its parts are being handed over or still playing. */
  busy: boolean;
  /** Lavalink has no clip playing or waiting (the next one starts from quiet). */
  idle: boolean;
  panel: { channelId: string; messageId: string } | null;
  downNoteAt: number;
}
const guilds = new Map<string, GuildTts>();
const lastSpeaker = new Map<string, { userId: string; at: number }>();
const limiter = new UserLimiter();
/** Timing of first parts waiting to start, by clip id (deleted at trackStart; clips expire anyway). */
const timings = new Map<string, SpeechTiming>();

function stateOf(guildId: string): GuildTts {
  let s = guilds.get(guildId);
  if (!s) guilds.set(guildId, (s = { queue: new ClipQueue(), current: null, busy: false, idle: true, panel: null, downNoteAt: 0 }));
  return s;
}

/* ── Settings and preferences (cached; changes invalidate) ─────────────────────────────── */

interface TtsSettings {
  enabled: boolean;
  channelIds: string[];
  badWordFilter: boolean;
  /** The server's default voice key (null: the built-in default). */
  defaultVoice: string | null;
  pronunciations: Pronunciation[];
  /** The pronunciations as one replacer (built-ins plus the server's). */
  pronounce: (text: string) => string;
  /** Only members with one of these roles are read (empty: everyone). */
  allowedRoleIds: string[];
  announceNames: AnnounceNames;
  ignorePrefixes: string[];
  maxChars: number;
  speed: TtsSpeed;
  maxQueue: number;
}
const settingsCache = new Map<string, { at: number; s: TtsSettings }>();
export function invalidateTtsSettings(guildId: string): void {
  settingsCache.delete(guildId);
}
export async function ttsSettings(guildId: string): Promise<TtsSettings> {
  const hit = settingsCache.get(guildId);
  if (hit && Date.now() - hit.at < 60_000) return hit.s;
  const t = (await getGuildSettings(guildId))?.tts;
  const pronunciations: Pronunciation[] = (t?.pronunciations ?? []).flatMap((p) => (p.word && p.as ? [{ word: p.word, as: p.as }] : []));
  const s: TtsSettings = {
    enabled: t?.enabled !== false, channelIds: [...(t?.channelIds ?? [])], badWordFilter: !!t?.badWordFilter, defaultVoice: t?.defaultVoice ?? null,
    pronunciations, pronounce: compilePronunciations(pronunciations),
    allowedRoleIds: [...(t?.allowedRoleIds ?? [])], announceNames: (t?.announceNames as AnnounceNames | undefined) ?? 'change', ignorePrefixes: [...(t?.ignorePrefixes ?? [])],
    maxChars: t?.maxChars ?? ttsRules.maxChars, speed: (t?.speed as TtsSpeed | undefined) ?? 'normal', maxQueue: t?.maxQueue ?? ttsRules.maxQueue,
  };
  settingsCache.set(guildId, { at: Date.now(), s });
  return s;
}

interface Prefs { optOut: boolean; voice: string | null; matchLanguage: boolean }
const prefsCache = new Map<string, { at: number; p: Prefs }>();
export function invalidateTtsPrefs(userId: string): void {
  prefsCache.delete(userId);
}
async function prefsOf(userId: string): Promise<Prefs> {
  const hit = prefsCache.get(userId);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.p;
  const u = await User.findById(userId, { 'settings.ttsOptOut': 1, 'settings.ttsVoice': 1, 'settings.ttsMatchLanguage': 1 }).lean();
  const p = { optOut: !!u?.settings?.ttsOptOut, voice: u?.settings?.ttsVoice ?? null, matchLanguage: !!u?.settings?.ttsMatchLanguage };
  if (prefsCache.size > 5_000) prefsCache.clear();
  prefsCache.set(userId, { at: Date.now(), p });
  return p;
}

/**
 * Where TTS reads from: the channels an admin chose, or else the voice channel's own chat and the
 * channel TTS mode was started from (/join, /tts on), so it works straight away without /settings.
 */
export function readsFrom(settings: Pick<TtsSettings, 'channelIds'>, voiceChannelId: string, startedIn?: string | null): string[] {
  if (settings.channelIds.length) return settings.channelIds;
  return startedIn && startedIn !== voiceChannelId ? [voiceChannelId, startedIn] : [voiceChannelId];
}

/** Title of the TTS panel and the /tts replies. */
export function ttsTitle(): string {
  return `${titleIcon('tts')} TTS mode`;
}

/* ── Panel and status ───────────────────────────────────────────────────────────────────── */

function panelView(player: Player, settings: TtsSettings, ended?: string): BaseMessageOptions {
  const where = readsFrom(settings, player.voiceChannelId ?? '', player.textChannelId).map((c) => `<#${c}>`).join(' and ');
  const lines = ended ? [`-# ${ended}`] : [
    messageContent
      ? `Reading messages from people in <#${player.voiceChannelId}>, typed in ${where}.`
      : "Automatic reading is waiting for Discord's approval. Meanwhile, use `/tts say`.",
    '-# `/play` switches to music · `/tts me off` if you don\'t want to be read · `/tts off` to stop',
  ];
  return {
    embeds: [embed('music').setTitle(ttsTitle()).setDescription(lines.join('\n'))],
    components: ended ? [] : [row(new ButtonBuilder().setCustomId(makeId('tts', ANYONE, 'leave')).setLabel('Leave').setStyle(ButtonStyle.Secondary))],
    allowedMentions: { parse: [] },
  };
}

async function postPanel(client: Client, player: Player): Promise<void> {
  const ch = player.textChannelId ? client.channels.cache.get(player.textChannelId) : null;
  if (!ch?.isSendable()) return;
  const msg = await ch.send(panelView(player, await ttsSettings(player.guildId)));
  stateOf(player.guildId).panel = { channelId: msg.channelId, messageId: msg.id };
}

async function retirePanel(client: Client, guildId: string, player: Player, note: string): Promise<void> {
  const s = guilds.get(guildId);
  const p = s?.panel;
  if (!p) return;
  s.panel = null;
  const ch = client.channels.cache.get(p.channelId);
  if (ch?.isTextBased()) await ch.messages.edit(p.messageId, panelView(player, await ttsSettings(guildId), note)).catch(() => undefined);
}

export function isTtsPanel(guildId: string, messageId: string): boolean {
  return guilds.get(guildId)?.panel?.messageId === messageId;
}

/* ── Switching modes ────────────────────────────────────────────────────────────────────── */

/**
 * Into TTS mode: music stops (if any), the bot stays; panel and voice status say so. `by` started this
 * mode from `channelId`, which is read too (and gets the panel).
 */
export async function enterTts(client: Client, player: Player, by: string, channelId?: string): Promise<void> {
  if (channelId) player.textChannelId = channelId;
  const wasMusic = modeOf(player) === 'music' && !!(player.queue.current || player.queue.tracks.length);
  setMode(player, 'tts');
  player.setData('startedBy', by);
  if (wasMusic) await endMusic(client, player, 'Switched to TTS mode.');
  // Music's loop and pause would repeat or silence the clips
  if (player.repeatMode !== 'off') await player.setRepeatMode('off').catch(() => undefined);
  if (player.paused) await player.resume().catch(() => undefined);
  clearEmptyQueueTimer(player);
  if (player.voiceChannelId) await showStatus(client, player.guildId, player.voiceChannelId, ttsStatusText());
  await postPanel(client, player).catch((err) => logError('tts panel', err));
}

/**
 * Out of TTS mode (to music, or /tts off): waiting clips are dropped, a clip being read stops,
 * the panel ends and the status clears. The bot stays connected.
 */
export async function exitTts(client: Client, player: Player, note: string): Promise<void> {
  if (modeOf(player) !== 'tts') return;
  setMode(player, 'music');
  const s = stateOf(player.guildId);
  s.queue.clear().forEach(cancel);
  cancel(s.current);
  s.current = null;
  s.busy = false;
  s.idle = true;
  lastSpeaker.delete(player.guildId);
  // Later parts already handed to Lavalink go too
  player.queue.tracks.splice(0, player.queue.tracks.length, ...player.queue.tracks.filter((t) => !isTtsTrack(t)));
  if (isTtsTrack(player.queue.current)) await player.stopPlaying(false, false).catch(() => undefined);
  player.queue.previous.splice(0, player.queue.previous.length, ...player.queue.previous.filter((t) => !isTtsTrack(t)));
  await retirePanel(client, player.guildId, player, note);
  await clearNowPlaying(client, player.guildId);
}

/* ── Reading ────────────────────────────────────────────────────────────────────────────── */

/**
 * Queues text to be read in the server. Synthesis of every part starts right away (in order behind other
 * clips); the first part plays as soon as it's ready, the rest follow. `receivedAt` starts the timing log.
 */
export function speak(client: Client, player: Player, text: string, voiceKey: string | null, receivedAt = Date.now(), how: { speed?: TtsSpeed; maxQueue?: number } = {}): void {
  const s = stateOf(player.guildId);
  const timing: SpeechTiming = { received: receivedAt, cleaned: Date.now() };
  const clip: Clip = { parts: [], cancelled: false, timing };
  // A message dropped before a part's turn skips the engine for that part
  clip.parts = speechParts(text).map((part, i) => synthesize(part, voiceFor(voiceKey).key, () => clip.cancelled, i === 0 ? timing : undefined, how.speed));
  timing.parts = clip.parts.length;
  // Beyond the server's queue limit the oldest waiting messages are dropped, silently
  s.queue.push(clip, Date.now(), how.maxQueue).forEach(cancel);
  void pump(client, player.guildId).catch((err) => logError('tts', err));
}

/** Reads the next message when nothing is being read. */
async function pump(client: Client, guildId: string): Promise<void> {
  const s = guilds.get(guildId);
  if (!s || s.busy) return;
  const clip = s.queue.next(Date.now(), cancel);
  if (!clip) return;
  s.busy = true;
  s.current = clip;
  try {
    await handOver(client, guildId, s, clip);
  } finally {
    if (s.current === clip) s.current = null;
    // Nothing reached Lavalink, or it all played while later parts were made: on to the next message
    if (s.idle && s.busy) {
      s.busy = false;
      void pump(client, guildId).catch((err) => logError('tts', err));
    }
  }
}

/**
 * Hands a message's parts to Lavalink in order, each as soon as its audio is ready: the first plays at
 * once, the rest queue behind it. When a part isn't ready in time, the next one starts from quiet.
 */
async function handOver(client: Client, guildId: string, s: GuildTts, clip: Clip): Promise<void> {
  for (let i = 0; i < clip.parts.length; i++) {
    if (i === 0) clip.timing.turn = Date.now();
    const wav = await clip.parts[i];
    const player = lavalink()?.getPlayer(guildId);
    if (clip.cancelled || !player || modeOf(player) !== 'tts') return;
    if (!wav) {
      noteDown(client, player, s);
      continue;
    }
    const last = i === clip.parts.length - 1;
    const stored = storeClip(padWav(wav, s.idle ? ttsRules.leadMs : 0, last ? ttsRules.tailMs : 0));
    const res = await player.search({ query: stored.url }, client.user ?? undefined);
    const track = res.tracks[0] as Track | undefined;
    if (!track || clip.cancelled || modeOf(player) !== 'tts') {
      forgetClip(stored.id);
      if (!track) logError('tts', new Error(`Lavalink couldn't load a clip (${res.loadType})`));
      if (clip.cancelled || modeOf(player) !== 'tts') return;
      continue;
    }
    track.userData = { tts: 1 };
    if (i === 0) {
      clip.timing.loaded = Date.now();
      // Parts that never started (dropped by /play) aren't removed at trackStart
      if (timings.size > 200) timings.clear();
      timings.set(stored.id, clip.timing);
    }
    s.idle = false;
    await player.queue.add(track);
    if (!player.playing) await player.play();
  }
}

function noteDown(client: Client, player: Player, s: GuildTts): void {
  if (Date.now() - s.downNoteAt < ttsRules.downNoteMs) return;
  s.downNoteAt = Date.now();
  const ch = player.textChannelId ? client.channels.cache.get(player.textChannelId) : null;
  if (ch?.isSendable()) void ch.send(`${icon('error')} Text-to-speech isn't working right now, so some messages weren't read. Try again in a minute.`).catch(() => undefined);
}

/** Lavalink events for TTS: the next clip after each one, and cleanup when the bot leaves. */
export function attachTts(client: Client): void {
  const manager = lavalink();
  if (!manager) return;
  manager.on('queueEnd', (player, track) => {
    // After a clip, never lavalink-client's empty-queue leave: TTS mode stays, and /tts off has its own idle timer
    if (isTtsTrack(track)) {
      forgetClip(clipIdOf(track?.info.uri) ?? '');
      clearEmptyQueueTimer(player);
    }
    if (modeOf(player) !== 'tts') return;
    clearEmptyQueueTimer(player);
    const s = stateOf(player.guildId);
    s.idle = true;
    // A later part is still being made: it starts when ready (handOver)
    if (s.current) return;
    s.busy = false;
    void pump(client, player.guildId).catch((err) => logError('tts', err));
  });
  // How long the first part of a message took to start (no text; docs/TTS.md, "Speed")
  manager.on('trackStart', (_player, track) => {
    if (isTtsTrack(track)) noteUse('tts.clip', { guildId: _player.guildId });
    const id = isTtsTrack(track) ? clipIdOf(track?.info.uri) : null;
    const t = id ? timings.get(id) : undefined;
    if (!id || !t) return;
    timings.delete(id);
    logInfo('tts', describeTiming(t, Date.now()));
  });
  manager.on('playerDestroy', (player) => {
    const s = guilds.get(player.guildId);
    s?.queue.clear().forEach(cancel);
    cancel(s?.current ?? null);
    if (s) void retirePanel(client, player.guildId, player, 'Left the voice channel.');
    guilds.delete(player.guildId);
    lastSpeaker.delete(player.guildId);
  });
}

/** Names behind the mentions in a message (the message carries them; no member list needed). */
function namesIn(message: Message<true>): Names {
  return {
    user: (id) => message.mentions.members?.get(id)?.displayName ?? message.mentions.users.get(id)?.displayName ?? null,
    role: (id) => message.guild.roles.cache.get(id)?.name ?? null,
    channel: (id) => message.guild.channels.cache.get(id)?.name ?? null,
  };
}

/**
 * Every server message passes through here, so the cheap checks come first and nothing about the
 * message is kept unless it's read.
 */
export async function onTtsMessage(client: Client, message: Message): Promise<void> {
  const receivedAt = Date.now();
  if (!messageContent || !message.inGuild() || message.author.bot || message.system || message.webhookId) return;
  const player = lavalink()?.getPlayer(message.guildId);
  if (!player?.connected || !player.voiceChannelId || modeOf(player) !== 'tts') return;
  if (message.guild.voiceStates.cache.get(message.author.id)?.channelId !== player.voiceChannelId) return;
  if (!message.content || shouldSkip(message.content)) return;
  const settings = await ttsSettings(message.guildId);
  if (!settings.enabled || !readsFrom(settings, player.voiceChannelId, player.textChannelId).includes(message.channelId)) return;
  if (hasIgnoredPrefix(message.content, settings.ignorePrefixes)) return;
  if (settings.allowedRoleIds.length && !mayUseTts(settings, message.member?.roles.cache.keys() ?? [])) return;
  const prefs = await prefsOf(message.author.id);
  if (prefs.optOut || !limiter.allow(`${message.guildId}:${message.author.id}`)) return;
  const name = message.member?.displayName ?? message.author.displayName;
  readOut(client, player, settings, prefs, message.author.id, name, message.content, namesIn(message), receivedAt);
}

/**
 * Cleans the text and reads it in the right voice (tts/voices.ts): the language is detected on the text
 * with its Discord bits removed, and the cleanup follows the voice's language (slang and numbers are
 * English-only). False when nothing is left to say.
 */
function readOut(client: Client, player: Player, settings: TtsSettings, prefs: Prefs, userId: string, name: string, raw: string, names: Names | undefined, receivedAt: number): boolean {
  const opts = { filter: settings.badWordFilter, pronounce: settings.pronounce, maxChars: settings.maxChars };
  const plain = cleanText(raw, names, { ...opts, lang: 'none' });
  if (!plain) return false;
  const voice = chooseVoice(plain, { user: prefs.voice, server: settings.defaultVoice, matchLanguage: prefs.matchLanguage });
  const text = voice.language === 'en' ? cleanText(raw, names, opts) : plain;
  if (!text) return false;
  speak(client, player, withSpeaker(lastSpeaker, player.guildId, userId, settings.pronounce(name), text, Date.now(), voice.language, settings.announceNames), voice.key, receivedAt,
    { speed: settings.speed, maxQueue: settings.maxQueue });
  return true;
}

/** Whether a member with these roles may use TTS here (the server's roles setting; empty: everyone). */
export function mayUseTts(settings: Pick<TtsSettings, 'allowedRoleIds'>, roleIds: Iterable<string>): boolean {
  if (!settings.allowedRoleIds.length) return true;
  const has = new Set(roleIds);
  return settings.allowedRoleIds.some((r) => has.has(r));
}

const previewAt = new Map<string, number>();

/**
 * /tts voice's Preview: a short sample in that voice, in the voice channel when the member is listening
 * to OctBot in TTS mode (never over music), else as an audio file only they see. 'busy' when they
 * previewed less than previewMs ago; 'missing' when that voice isn't downloaded yet; null when the engine is down.
 */
export async function previewVoice(client: Client, guildId: string | null, userId: string, voiceChannelId: string | null, key: string): Promise<'voice' | 'busy' | 'missing' | { wav: Buffer; fallback?: string } | null> {
  const now = Date.now();
  if (now - (previewAt.get(userId) ?? 0) < ttsRules.previewMs) return 'busy';
  previewAt.set(userId, now);
  if (previewAt.size > 5_000) previewAt.clear();
  const voice = voiceFor(key);
  const text = previewText(voice);
  const player = guildId ? lavalink()?.getPlayer(guildId) : undefined;
  if (player?.connected && modeOf(player) === 'tts' && voiceChannelId && player.voiceChannelId === voiceChannelId) {
    speak(client, player, text, voice.key);
    return 'voice';
  }
  const got = await sample(text, voice.key);
  if (!got) return null;
  if (got.voice === voice.key) return { wav: got.wav };
  // A Google voice that fell back (Google unreachable or refusing): say so, with the fallback's sample
  return voice.group === 'google' ? { wav: got.wav, fallback: got.voice } : 'missing';
}

/** /tts say: the same cleaning, speaker name and limits as chat. */
export async function sayFor(client: Client, player: Player, userId: string, name: string, raw: string, names?: Names, receivedAt = Date.now()): Promise<'ok' | 'limited' | 'empty'> {
  const settings = await ttsSettings(player.guildId);
  if (hasIgnoredPrefix(raw, settings.ignorePrefixes)) return 'empty';
  if (!limiter.allow(`${player.guildId}:${userId}`)) return 'limited';
  return readOut(client, player, settings, await prefsOf(userId), userId, name, raw, names, receivedAt) ? 'ok' : 'empty';
}
