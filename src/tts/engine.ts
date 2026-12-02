import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { env } from '../config/env';
import { ttsRules } from '../content/tts';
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
 * Speech for the text as WAV, or null when the speech container is down or too slow (the reason is logged without the
 * text). `cancelled` is checked once its turn comes, so clips dropped while waiting never use the engine.
 */
export async function synthesize(text: string, voiceId: string, cancelled: () => boolean = () => false): Promise<Buffer | null> {
  return synthLimit.run(async () => {
    if (cancelled()) return null;
    try {
      const res = await fetch(`${env.TTS_ENGINE_URL}/synthesize`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text, voice: voiceId }),
        signal: AbortSignal.timeout(ttsRules.synthTimeoutMs),
      });
      if (!res.ok) {
        logInfo('tts', `the speech engine answered ${res.status}`);
        return null;
      }
      return Buffer.from(await res.arrayBuffer());
    } catch (err) {
      logInfo('tts', `the speech engine is unreachable (${(err as Error).name})`);
      return null;
    }
  });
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
