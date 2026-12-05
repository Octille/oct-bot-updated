import { createHash, randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { env } from '../config/env';
import { ttsRules, type TtsSpeed } from '../content/tts';
import { findVoice, googleEnabled, previewText, setBuiltInVoice, voiceInLanguage, type TtsVoice } from '../content/ttsVoices';
import { GoogleError, googleSpeech } from './google';
import { logError, logInfo } from '../lib/logger';
import { Limiter } from './queue';
import { healthResponse } from '../services/monitor';

/**
 * Speech from our own Kokoro container (tts-engine/), so message text never leaves the server.
 *
 * Lavalink can only play URLs, so a clip goes: text → tts-engine → WAV held in memory under a random
 * one-time id → served by a small HTTP server inside the bot (internal network only) → Lavalink plays
 * `TTS_AUDIO_URL/<id>.wav`. The text is never in a URL, a log line or an error message.
 */

const clips = new Map<string, { wav: Buffer; timer: NodeJS.Timeout }>();
const synthLimit = new Limiter(ttsRules.maxSynthesizing);

/**
 * Recent short phrases ("lol", "oct said, hi"), keyed by a hash of voice and text, oldest first. In
 * memory only (gone on restart) and never logged; a hit skips the engine.
 */
const cache = new Map<string, Buffer>();

/** When each stage of a message's first part happened (ms timestamps), for the timing log. No text. */
export interface SpeechTiming {
  received: number;
  cleaned: number;
  engineStart?: number;
  audioReady?: number;
  /** The engine's own breakdown (its x-tts-timing header), or "cached". */
  engine?: string;
  /** The voice the engine used (its x-tts-voice header: the default when the one asked for isn't there). */
  voice?: string;
  /** When its turn came (the previous message had finished playing). */
  turn?: number;
  loaded?: number;
  parts?: number;
}

/** One log line: how long each stage took until the first part started playing at `started`. */
export function describeTiming(t: SpeechTiming, started: number): string {
  const ms = (a?: number, b?: number) => (a !== undefined && b !== undefined ? `${b - a}` : '?');
  return `first audio after ${started - t.received} ms: clean ${ms(t.received, t.cleaned)} · queue ${ms(t.cleaned, t.engineStart)} · engine ${ms(t.engineStart, t.audioReady)} (${t.engine ?? '?'}) · waited for the previous message ${t.turn !== undefined && t.audioReady !== undefined ? Math.max(0, t.turn - t.audioReady) : '?'} · load ${ms(t.turn !== undefined && t.audioReady !== undefined ? Math.max(t.turn, t.audioReady) : t.audioReady, t.loaded)} · start ${ms(t.loaded, started)} · ${t.parts ?? 1} part(s) · voice ${t.voice ?? '?'}`;
}

/**
 * Speech for the text as WAV, or null when the speech container is down or too slow (the reason is logged without the
 * text). `cancelled` is checked once its turn comes, so clips dropped while waiting never use the engine. `timing`, when
 * given, gets the engine's start and end.
 */
export async function synthesize(text: string, voiceKey: string, cancelled: () => boolean = () => false, timing?: SpeechTiming, speed: TtsSpeed = 'normal'): Promise<Buffer | null> {
  const key = createHash('sha256').update(`${voiceKey}\n${speed}\n${text}`).digest('base64');
  const cacheable = ttsRules.cacheEntries > 0 && text.length <= ttsRules.cacheChars;
  const hit = cacheable ? cache.get(key) : undefined;
  if (hit) {
    // Most recently used goes last
    cache.delete(key);
    cache.set(key, hit);
    if (timing) {
      timing.engineStart = timing.audioReady = Date.now();
      timing.engine = 'cached';
    }
    return hit;
  }
  return synthLimit.run(async () => {
    if (cancelled()) return null;
    if (timing) timing.engineStart = Date.now();
    const google = findVoice(voiceKey);
    if (google?.group === 'google' && googleEnabled()) {
      const wav = await fromGoogle(text, google, timing, speed === 'slow');
      if (wav) return remember(key, cacheable, wav);
      voiceKey = voiceInLanguage(google.language, { ...google, group: 'natural' }).key;
    }
    try {
      const res = await fetch(`${env.TTS_ENGINE_URL}/synthesize`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text, voice: voiceKey, speed }),
        signal: AbortSignal.timeout(ttsRules.synthTimeoutMs + text.length * ttsRules.synthMsPerChar),
      });
      if (!res.ok) {
        logInfo('tts', `the speech engine answered ${res.status}`);
        return null;
      }
      const wav = Buffer.from(await res.arrayBuffer());
      if (timing) {
        timing.audioReady = Date.now();
        timing.engine = res.headers.get('x-tts-timing') ?? undefined;
        timing.voice = res.headers.get('x-tts-voice') ?? undefined;
      }
      return remember(key, cacheable, wav);
    } catch (err) {
      logInfo('tts', `the speech engine is unreachable (${(err as Error).name})`);
      return null;
    }
  });
}

/**
 * The WAV with silence added before and after the speech (16-bit PCM from the speech container). Silence
 * goes before a part that starts from quiet, since Discord drops the first moment of audio after silence,
 * and after a message's last part, so its last word isn't clipped.
 */
export function padWav(wav: Buffer, leadMs: number, tailMs: number): Buffer {
  if (wav.length < 44 || wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') return wav;
  let rate = 0;
  let align = 2;
  for (let at = 12; at + 8 <= wav.length; ) {
    const id = wav.toString('ascii', at, at + 4);
    const size = wav.readUInt32LE(at + 4);
    if (id === 'fmt ') {
      rate = wav.readUInt32LE(at + 12);
      align = wav.readUInt16LE(at + 20);
    } else if (id === 'data' && rate) {
      const silence = (ms: number) => Buffer.alloc(Math.round((rate * ms) / 1000) * align);
      const lead = silence(leadMs);
      const tail = silence(tailMs);
      const head = Buffer.from(wav.subarray(0, at + 8));
      const total = size + lead.length + tail.length;
      head.writeUInt32LE(total, at + 4);
      head.writeUInt32LE(head.length - 8 + total, 4);
      return Buffer.concat([head, lead, wav.subarray(at + 8, at + 8 + size), tail]);
    }
    at += 8 + size + (size % 2);
  }
  return wav;
}

/** Preview samples for the dashboard, by voice and speed (our own sentence, no user text); the oldest go first. */
const previews = new Map<string, Buffer>();
const MAX_PREVIEWS = 60;

/**
 * A voice's preview sample as WAV (the dashboard plays it in the browser), or null when the engine is down.
 * Cached, except when the voice fell back to another one (so it's tried again next time).
 */
export async function previewAudio(voice: TtsVoice, speed: TtsSpeed = 'normal'): Promise<Buffer | null> {
  const key = `${voice.key}|${speed}`;
  const hit = previews.get(key);
  if (hit) return hit;
  const got = await sample(previewText(voice), voice.key, speed);
  if (!got) return null;
  if (got.voice === voice.key) {
    previews.set(key, got.wav);
    if (previews.size > MAX_PREVIEWS) previews.delete(previews.keys().next().value!);
  }
  return got.wav;
}

function remember(key: string, cacheable: boolean, wav: Buffer): Buffer {
  if (cacheable) {
    cache.set(key, wav);
    if (cache.size > ttsRules.cacheEntries) cache.delete(cache.keys().next().value!);
  }
  return wav;
}

let fallbacks = { count: 0, loggedAt: 0 };

/**
 * A part in a Google Translate voice (tts/google.ts), levelled by the speech container like our own voices;
 * null when Google failed (the caller falls back to our engine). Logs "fallback used" and why, never the text,
 * at most once a minute.
 */
async function fromGoogle(text: string, voice: TtsVoice, timing?: SpeechTiming, slow = false): Promise<Buffer | null> {
  const t = Date.now();
  try {
    const mp3 = await googleSpeech(text, voice, fetch, slow);
    const fetched = Date.now();
    const res = await fetch(`${env.TTS_ENGINE_URL}/level`, {
      method: 'POST',
      headers: { 'content-type': 'audio/mpeg' },
      body: new Uint8Array(mp3),
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) throw new GoogleError(`levelling answered ${res.status}`, false);
    const wav = Buffer.from(await res.arrayBuffer());
    if (timing) {
      timing.audioReady = Date.now();
      timing.engine = `google ${fetched - t} ${res.headers.get('x-tts-timing') ?? ''}`.trim();
      timing.voice = voice.key;
    }
    return wav;
  } catch (err) {
    fallbacks.count++;
    if (Date.now() - fallbacks.loggedAt > 60_000) {
      logInfo('tts', `Google Translate fallback used (${err instanceof GoogleError ? err.reason : (err as Error).name}${fallbacks.count > 1 ? `; ${fallbacks.count} times since the last note` : ''})`);
      fallbacks = { count: 0, loggedAt: Date.now() };
    }
    return null;
  }
}

/**
 * A voice sample for /tts voice's Preview: the WAV and the voice the engine actually used (another one
 * when this voice isn't downloaded yet), or null when the engine is down.
 */
export async function sample(text: string, voiceKey: string, speed: TtsSpeed = 'normal'): Promise<{ wav: Buffer; voice: string } | null> {
  const timing: SpeechTiming = { received: Date.now(), cleaned: Date.now() };
  const wav = await synthesize(text, voiceKey, undefined, timing, speed);
  return wav ? { wav, voice: timing.voice ?? voiceKey } : null;
}

/** Keeps a clip for Lavalink to fetch; returns its URL. Forgotten when played (forgetClip) or after the TTL. */
export function storeClip(wav: Buffer): { id: string; url: string } {
  const id = randomUUID();
  const timer = setTimeout(() => clips.delete(id), ttsRules.clipTtlMs);
  timer.unref();
  clips.set(id, { wav, timer });
  return { id, url: `${env.TTS_AUDIO_URL.replace(/\/$/, '')}/tts/${id}.wav` };
}

export function forgetClip(id: string): void {
  const c = clips.get(id);
  if (!c) return;
  clearTimeout(c.timer);
  clips.delete(id);
}

/** The clip id in a URL we made, or null. */
export function clipIdOf(url: string | null | undefined): string | null {
  return url?.match(/\/tts\/([0-9a-f-]{36})\.wav$/)?.[1] ?? null;
}

/**
 * The built-in default voice follows the speech container's (TTS_ENGINE: Google's US English for
 * google_translate, the robot voice for espeak, Cori for piper): asked at startup (every 15 s until it
 * answers) and every 10 minutes; content/ttsVoices.ts keeps the last answer.
 */
export function watchEngineDefault(): void {
  const ask = async (): Promise<boolean> => {
    try {
      const v = (await (await fetch(`${env.TTS_ENGINE_URL}/voices`, { signal: AbortSignal.timeout(5_000) })).json()) as { default?: string };
      if (v.default) setBuiltInVoice(v.default);
      return !!v.default;
    } catch {
      return false;
    }
  };
  // Until the speech container first answers (it may still be starting), every 15 s; then every 10 minutes
  const first = setInterval(() => void ask().then((ok) => ok && clearInterval(first)), 15_000);
  first.unref();
  void ask().then((ok) => ok && clearInterval(first));
  setInterval(() => void ask(), 10 * 60_000).unref();
}

let server: Server | null = null;

/** The audio server Lavalink fetches clips from. Serves stored clips only (with byte ranges); logs nothing per request. */
export function startAudioServer(): void {
  if (server) return;
  server = createServer((req, res) => {
    // The Docker health check (services/monitor.ts)
    if (req.method === 'GET' && req.url === '/health') {
      const h = healthResponse();
      res.writeHead(h.status, { 'content-type': 'text/plain' }).end(h.body);
      return;
    }
    const id = req.url?.match(/^\/tts\/([0-9a-f-]{36})\.wav$/)?.[1];
    const clip = id ? clips.get(id) : undefined;
    if (!clip || (req.method !== 'GET' && req.method !== 'HEAD')) {
      res.writeHead(404).end();
      return;
    }
    const size = clip.wav.length;
    const range = req.headers.range?.match(/^bytes=(\d*)-(\d*)$/);
    let start = 0;
    let end = size - 1;
    if (range) {
      start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
      end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      if (start > end || start >= size) {
        res.writeHead(416, { 'content-range': `bytes */${size}` }).end();
        return;
      }
    }
    res.writeHead(range ? 206 : 200, {
      'content-type': 'audio/wav',
      'content-length': end - start + 1,
      'accept-ranges': 'bytes',
      ...(range ? { 'content-range': `bytes ${start}-${end}/${size}` } : {}),
    });
    res.end(req.method === 'HEAD' ? undefined : clip.wav.subarray(start, end + 1));
  });
  server.on('error', (err) => logError('tts audio server', err));
  server.listen(env.TTS_AUDIO_PORT, env.TTS_AUDIO_HOST, () => logInfo('tts', `audio server on ${env.TTS_AUDIO_HOST}:${env.TTS_AUDIO_PORT}`));
}

export function stopAudioServer(): void {
  server?.close();
  server = null;
}
