import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_VOICE, PREVIEW_TEXT, SAID, TTS_LANGUAGES, TTS_VOICES, voiceFor, voiceLabel } from '../src/content/ttsVoices';
import { chooseVoice, detectLanguage } from '../src/tts/voices';
import { withSpeaker } from '../src/tts/text';

const engine = JSON.parse(readFileSync(join(__dirname, '../tts-engine/voices.json'), 'utf8')) as { default: string; voices: Record<string, { baked?: boolean; model?: { md5: string }; espeak?: { voice: string } }> };

describe('TTS voice catalogue', () => {
  it('matches the speech container (tts-engine/voices.json): robot voices are eSpeak, natural ones Piper', () => {
    expect(TTS_VOICES.map((v) => v.key).sort()).toEqual(Object.keys(engine.voices).sort());
    for (const v of TTS_VOICES) {
      const e = engine.voices[v.key]!;
      if (v.group === 'robot') expect(e.espeak?.voice, v.key).toBeTruthy();
      // Downloaded natural voices are pinned by checksum; the first three are in the image
      else expect(e.baked || /^[0-9a-f]{32}$/.test(e.model?.md5 ?? ''), v.key).toBe(true);
    }
    expect(DEFAULT_VOICE).toBe('robot');
    expect(engine.voices[engine.default]?.baked).toBe(true); // Piper's default (TTS_ENGINE=piper) never needs a download
    // Every language has a robot voice
    for (const lang of Object.keys(TTS_LANGUAGES)) expect(TTS_VOICES.some((v) => v.group === 'robot' && v.language === lang), lang).toBe(true);
  });

  it('keeps the keys members saved before (female, male, british), and labels read well', () => {
    for (const key of ['female', 'male', 'british']) expect(voiceFor(key).key).toBe(key);
    expect(voiceLabel(voiceFor('davefx'))).toBe('Natural · Spanish (Spain) · Dave (male)');
    expect(voiceLabel(voiceFor('retro'))).toBe('Robot · Retro (Klatt)');
    expect(voiceLabel(voiceFor('robot-es'))).toBe('Robot · Spanish');
    expect(voiceFor('gone').key).toBe(DEFAULT_VOICE);
    // Every language has a preview line and a "said"
    for (const lang of Object.keys(TTS_LANGUAGES)) {
      expect(PREVIEW_TEXT[lang as keyof typeof PREVIEW_TEXT]).toContain('{name}');
      expect(SAID[lang as keyof typeof SAID]).toBeTruthy();
    }
    expect(new Set(TTS_VOICES.map((v) => v.key)).size).toBe(TTS_VOICES.length);
    // /settings' three default-voice menus: 25 options each at most (the first also has "built in")
    expect(TTS_VOICES.filter((v) => v.group === 'robot' && v.language === 'en').length).toBeLessThanOrEqual(24);
    expect(TTS_VOICES.filter((v) => v.group === 'robot' && v.language !== 'en').length).toBeLessThanOrEqual(25);
    expect(TTS_VOICES.filter((v) => v.group === 'natural').length).toBeLessThanOrEqual(25);
  });
});

describe('which voice reads a message', () => {
  const none = { user: null, server: null, matchLanguage: false };

  it("the member's voice, else the server's default, else the built-in one", () => {
    expect(chooseVoice('hello there friends of mine', none).key).toBe(DEFAULT_VOICE);
    expect(chooseVoice('hello there', { ...none, server: 'kristin' }).key).toBe('kristin');
    expect(chooseVoice('hello there', { ...none, server: 'kristin', user: 'norman' }).key).toBe('norman');
    expect(chooseVoice('hello there', { ...none, server: 'nope', user: 'gone' }).key).toBe(DEFAULT_VOICE);
  });

  it('matches the language of clear messages in three languages', () => {
    const c = { user: 'norman', server: null, matchLanguage: true };
    expect(chooseVoice('La tetera morada cantaba suavemente mientras siete tortugas esperaban afuera.', c).language).toBe('es');
    expect(chooseVoice('La bouilloire violette chantait doucement pendant que sept tortues attendaient dehors.', c).key).toBe('pierre'); // same gender as Norman
    expect(chooseVoice('Ich bin heute sehr müde und gehe früh schlafen.', c).key).toBe('thorsten');
    expect(chooseVoice('The purple kettle sang softly while seven turtles waited outside.', c).key).toBe('norman');
  });

  it('robot voices switch to the robot voice for that language, also without spaces (Chinese)', () => {
    const c = { user: 'retro', server: null, matchLanguage: true };
    expect(chooseVoice('Mañana vamos a la playa con mis amigos porque hace mucho calor.', c).key).toBe('robot-es');
    expect(chooseVoice('紫色的水壶轻轻地唱着歌，七只乌龟在外面等着。', c).key).toBe('robot-zh');
    expect(chooseVoice('Jag ska åka till affären och köpa mjölk och bröd ikväll.', c).key).toBe('robot-sv');
    expect(chooseVoice('The purple kettle sang softly while seven turtles waited outside.', { ...c, user: 'robot-es' }).key).toBe('robot');
    expect(chooseVoice('你好', c).key).toBe('retro'); // too short
  });

  it("uses the server's default when it speaks that language", () => {
    expect(chooseVoice('Mañana vamos a la playa con mis amigos porque hace mucho calor.', { user: 'british', server: 'sharvard', matchLanguage: true }).key).toBe('sharvard');
  });

  it('short or unclear messages keep the member\'s voice, and it\'s off unless asked for', () => {
    const c = { user: 'kristin', server: null, matchLanguage: true };
    for (const t of ['ok', 'hola', 'merci beaucoup', 'lol same here bro', 'ciao come stai']) expect(chooseVoice(t, c).key, t).toBe('kristin');
    expect(detectLanguage('hola amigo')).toBeNull();
    expect(chooseVoice('La tetera morada cantaba suavemente mientras siete tortugas esperaban afuera.', { ...c, matchLanguage: false }).key).toBe('kristin');
  });
});

describe('the speaker name in the voice\'s language', () => {
  it('says "said" in that language', () => {
    expect(withSpeaker(new Map(), 'g', 'u', 'Oct', 'hola', Date.now(), 'es')).toBe('Oct dijo, hola');
    expect(withSpeaker(new Map(), 'g', 'u', 'Oct', 'hi')).toBe('Oct said, hi');
  });
});
