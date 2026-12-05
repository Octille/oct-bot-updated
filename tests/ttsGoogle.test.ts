import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/logger', () => ({ logError: vi.fn(), logInfo: vi.fn(), logNotice: vi.fn() }));

import { audioOf, Backoff, backoff, googleRules, googleSpeech, rpcBody } from '../src/tts/google';
import { findVoice, googleEnabled, offeredVoices, setBuiltInVoice, voiceFor } from '../src/content/ttsVoices';
import { chooseVoice } from '../src/tts/voices';
import { previewAudio, synthesize } from '../src/tts/engine';
import { logInfo } from '../src/lib/logger';

const reply = (b64: string) => `)]}'\n\n123\n[["wrb.fr","jQ1olc","[\\"${b64}\\"]",null,null,null,"generic"]]`;
const MP3 = Buffer.from('fake mp3 bytes').toString('base64');

afterEach(() => {
  setBuiltInVoice('robot');
  backoff.ok();
  vi.unstubAllGlobals();
});

describe('Google Translate requests', () => {
  it('sends what Translate\'s page sends: the text and the language, nothing else', () => {
    const body = decodeURIComponent(rpcBody('the purple kettle', 'es').replace(/^f\.req=/, '').replace(/&$/, ''));
    expect(JSON.parse(body)).toEqual([[['jQ1olc', '["the purple kettle","es",null,"null"]', null, 'generic']]]);
  });

  it('reads the MP3 out of the answer, or nothing', () => {
    expect(audioOf(reply(MP3))?.toString()).toBe('fake mp3 bytes');
    expect(audioOf(')]}\'\n[["wrb.fr","jQ1olc","[]"]]')).toBeNull();
  });

  it('uses the accent\'s Google domain, and pauses (longer each time) after a refusal', async () => {
    const calls: string[] = [];
    const ok = vi.fn(async (url: string) => (calls.push(url), new Response(reply(MP3))));
    expect((await googleSpeech('hello', findVoice('gt-en-au')!, ok as never)).toString()).toBe('fake mp3 bytes');
    expect(calls[0]).toBe('https://translate.google.com.au/_/TranslateWebserverUi/data/batchexecute');

    const limited = vi.fn(async () => new Response('', { status: 429 }));
    await expect(googleSpeech('hello', findVoice('gt-en-us')!, limited as never)).rejects.toMatchObject({ reason: 'answered 429', refused: true });
    // Paused: Google isn't asked at all
    await expect(googleSpeech('hello', findVoice('gt-en-us')!, ok as never)).rejects.toMatchObject({ reason: 'paused after a refusal' });
    expect(ok).toHaveBeenCalledTimes(1);

    const b = new Backoff();
    b.refused(0);
    expect(b.paused(googleRules.firstPauseMs - 1)).toBe(true);
    expect(b.paused(googleRules.firstPauseMs)).toBe(false);
    b.refused(0);
    expect(b.paused(googleRules.firstPauseMs * 2 - 1)).toBe(true);
    for (let i = 0; i < 20; i++) b.refused(0);
    expect(b.paused(googleRules.maxPauseMs)).toBe(false);
  });
});

describe('the Google switch', () => {
  it('is off unless the speech container\'s default is a Google voice', () => {
    expect(googleEnabled()).toBe(false);
    expect(offeredVoices().some((v) => v.group === 'google')).toBe(false);
    // A saved Google voice isn't used while it's off
    expect(voiceFor('gt-en-gb').key).toBe('robot');
    expect(chooseVoice('hello there', { user: 'gt-en-gb', server: null, matchLanguage: false }).key).toBe('robot');

    setBuiltInVoice('gt-en-us');
    expect(googleEnabled()).toBe(true);
    expect(offeredVoices()[0]!.key).toBe('gt-en-us');
    expect(chooseVoice('hello there', { user: null, server: null, matchLanguage: false }).key).toBe('gt-en-us');
    expect(chooseVoice('hello there', { user: 'gt-en-gb', server: null, matchLanguage: false }).key).toBe('gt-en-gb');
  });

  it('matches the message\'s language with Google\'s voice for it (4+ words, confident)', () => {
    setBuiltInVoice('gt-en-us');
    const c = { user: 'gt-en-in', server: null, matchLanguage: true };
    expect(chooseVoice('Mañana vamos a la playa con mis amigos porque hace mucho calor.', c).key).toBe('gt-es-es');
    expect(chooseVoice('Ich bin heute sehr müde und gehe früh schlafen.', c).key).toBe('gt-de');
    expect(chooseVoice('紫色的水壶轻轻地唱着歌，七只乌龟在外面等着。', c).key).toBe('gt-zh');
    expect(chooseVoice('ok merci', c).key).toBe('gt-en-in');
  });
});

describe('when Google fails', () => {
  it('falls back to our own engine in that language and logs only "fallback used"', async () => {
    setBuiltInVoice('gt-en-us');
    const asked: { url: string; body?: string }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { body?: string }) => {
      asked.push({ url, body: typeof init?.body === 'string' ? init.body : undefined });
      if (url.includes('translate.google')) return new Response('', { status: 503 });
      return new Response(Buffer.from('RIFF local'), { headers: { 'x-tts-voice': 'sharvard' } });
    }));
    const timing = { received: 0, cleaned: 0 } as never;
    const wav = await synthesize('una frase inventada para probar', 'gt-es-mx', undefined, timing);
    expect(wav?.toString()).toBe('RIFF local');
    const local = asked.find((a) => a.url.endsWith('/synthesize'))!;
    expect(JSON.parse(local.body!)).toEqual({ text: 'una frase inventada para probar', voice: 'sharvard', speed: 'normal' });
    const notes = vi.mocked(logInfo).mock.calls.map((c) => c[1]);
    expect(notes.some((n) => n.startsWith('Google Translate fallback used (answered 503'))).toBe(true);
    expect(notes.join(' ')).not.toContain('inventada');
  });
});

describe('dashboard voice previews', () => {
  it('are made once per voice and speed (our own sentence), and a fallback isn\'t kept', async () => {
    const bodies: { text: string; voice: string; speed: string }[] = [];
    let answerAs: string | null = null;
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: { body?: string }) => {
      const b = JSON.parse(init!.body!);
      bodies.push(b);
      return new Response(Buffer.from(`RIFF ${b.voice}`), { headers: { 'x-tts-voice': answerAs ?? b.voice } });
    }));
    const deep = findVoice('deep')!;
    expect((await previewAudio(deep, 'slow'))?.toString()).toBe('RIFF deep');
    await previewAudio(deep, 'slow');
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toEqual({ text: "Hi, I'm OctBot. This is how I sound when I read your messages.", voice: 'deep', speed: 'slow' });
    await previewAudio(deep, 'fast');
    expect(bodies).toHaveLength(2);

    answerAs = 'robot'; // the engine fell back to another voice
    const croak = findVoice('croak')!;
    await previewAudio(croak);
    await previewAudio(croak);
    expect(bodies.filter((b) => b.voice === 'croak')).toHaveLength(2);
  });
});
