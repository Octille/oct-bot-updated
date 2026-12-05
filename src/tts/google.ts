import type { TtsVoice } from '../content/ttsVoices';

/**
 * Google Translate's text-to-speech (docs/TTS.md, "Google Translate voices"), the way gTTS gets it: one
 * request per part (our parts are at most 160 characters; Google takes about 200), MP3 back. This is
 * Translate's website endpoint, not an API Google offers: it can change or refuse us at any time, so
 * every failure falls back to our own engine (tts/engine.ts), and refusals pause it (backoff below).
 *
 * Only the text being read and its language go to Google (from the bot's server, not the member's);
 * nothing about the request is logged.
 */

export const googleRules = {
  /** Google must answer within this, or the part falls back. */
  timeoutMs: 3_000,
  /** After a refusal (429, 5xx, no audio), Google isn't asked for this long; doubles each time, up to maxPauseMs. */
  firstPauseMs: 30_000,
  maxPauseMs: 10 * 60_000,
} as const;

/** Why Google wasn't used for a part (no text): logged as "fallback used (<reason>)". */
export class GoogleError extends Error {
  constructor(readonly reason: string, readonly refused: boolean) {
    super(reason);
  }
}

const RPC = 'jQ1olc';

/** The form body Translate's page sends: [[["jQ1olc","[text,lang,speed,\"null\"]",null,"generic"]]]. */
export function rpcBody(text: string, lang: string, slow = false): string {
  // The third value is the speed: true for slow, null for normal (there's no fast)
  const rpc = [[[RPC, JSON.stringify([text, lang, slow ? true : null, 'null']), null, 'generic']]];
  return `f.req=${encodeURIComponent(JSON.stringify(rpc))}&`;
}

/** The MP3 in Translate's answer (base64 inside its JSON), or null. */
export function audioOf(body: string): Buffer | null {
  const m = body.match(/jQ1olc","\[\\"([A-Za-z0-9+/=]+)\\"]/);
  if (!m) return null;
  const mp3 = Buffer.from(m[1]!, 'base64');
  return mp3.length ? mp3 : null;
}

/** Pauses Google after refusals, longer each time; a success resets it. */
export class Backoff {
  private until = 0;
  private pause: number = googleRules.firstPauseMs;
  paused(now = Date.now()): boolean {
    return now < this.until;
  }
  refused(now = Date.now()): void {
    this.until = now + this.pause;
    this.pause = Math.min(this.pause * 2, googleRules.maxPauseMs);
  }
  ok(): void {
    this.pause = googleRules.firstPauseMs;
    this.until = 0;
  }
}

export const backoff = new Backoff();

/** MP3 for the text in the voice's language and accent. Throws GoogleError (no text in it). */
export async function googleSpeech(text: string, voice: TtsVoice, fetchFn: typeof fetch = fetch, slow = false): Promise<Buffer> {
  const g = voice.google;
  if (!g) throw new GoogleError('not a Google voice', false);
  if (backoff.paused()) throw new GoogleError('paused after a refusal', false);
  let res: Response;
  try {
    res = await fetchFn(`https://translate.google.${g.tld}/_/TranslateWebserverUi/data/batchexecute`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded;charset=utf-8',
        referer: `https://translate.google.${g.tld}/`,
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
      },
      body: rpcBody(text, g.lang, slow),
      signal: AbortSignal.timeout(googleRules.timeoutMs),
    });
  } catch (err) {
    throw new GoogleError(`unreachable: ${(err as Error).name}`, false);
  }
  if (res.status === 429 || res.status >= 500) {
    backoff.refused();
    throw new GoogleError(`answered ${res.status}`, true);
  }
  if (!res.ok) throw new GoogleError(`answered ${res.status}`, false);
  const mp3 = audioOf(await res.text());
  if (!mp3) {
    backoff.refused();
    throw new GoogleError('no audio in the answer', true);
  }
  backoff.ok();
  return mp3;
}
