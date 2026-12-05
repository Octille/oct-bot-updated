import { describe, expect, it } from 'vitest';
import { compilePronunciations, expandSlang, numberWords, ordinalWords, sayNumbers, unshout } from '../src/tts/speech';
import { cleanText } from '../src/tts/text';

const say = (text: string, opts: Parameters<typeof cleanText>[2] = {}) => cleanText(text, undefined, opts);

describe('TTS cleanup: Discord bits', () => {
  it('mentions say names, links "a link", custom emoji their name, Unicode emoji nothing, spoilers stay hidden', () => {
    const names = { user: (id: string) => (id === '1' ? 'Mira' : null), role: () => 'Mods', channel: () => 'general' };
    expect(cleanText('hey <@1> and <@&2> see <#3>', names)).toBe('hey Mira and Mods see general');
    expect(say('look https://example.com/x?y=1 now')).toBe('look a link now');
    expect(say('nice <:party_parrot:123456> 🎉🎉🎉')).toBe('nice party parrot');
    expect(say('the ending is ||everyone wins||')).toBe('the ending is spoiler');
  });
});

describe('TTS cleanup: slang', () => {
  it('reads common short forms as words, whole words only, any case', () => {
    expect(expandSlang('idk tbh, brb')).toBe("I don't know to be honest, be right back");
    expect(say('LOL gg wp')).toBe('L O L good game well played');
    expect(say('coming w/ my cat, not w/o snacks')).toBe('coming with my cat, not without snacks');
    expect(say('wdym ngl imo btw irl omg')).toBe('what do you mean not gonna lie in my opinion by the way in real life oh my god');
    // Inside other words, nothing changes
    expect(say('lollipop eggs golden')).toBe('lollipop eggs golden');
  });

  it('is skipped for other languages', () => {
    expect(say('gg tbh 10k', { lang: 'es' })).toBe('gg tbh 10k');
  });
});

describe('TTS cleanup: numbers and symbols', () => {
  it('says numbers as words', () => {
    expect(numberWords(0)).toBe('zero');
    expect(numberWords(42)).toBe('forty-two');
    expect(numberWords(1205)).toBe('one thousand two hundred five');
    expect(numberWords(3_000_017)).toBe('three million seventeen');
    expect(ordinalWords(2)).toBe('second');
    expect(ordinalWords(21)).toBe('twenty-first');
    expect(ordinalWords(40)).toBe('fortieth');
  });

  it('ordinals, thousands and millions, times, percent, money, x2 and symbols', () => {
    expect(say('I came 2nd and 23rd')).toBe('I came second and twenty-third');
    expect(say('10k views, 1.5m likes')).toBe('ten thousand views, one point five million likes');
    expect(say('meet at 3:45 or 7:00 or 9:05')).toBe("meet at three forty-five or seven o'clock or nine oh five");
    expect(say('50% off')).toBe('fifty percent off');
    expect(say('costs $5, $1 or $2.50, maybe $10k')).toBe('costs five dollars, one dollar or two dollars fifty, maybe ten thousand dollars');
    expect(say('damage x2 and 3x faster')).toBe('damage times two and three times faster');
    expect(say('salt & pepper, 2+2 = 4, rank #1')).toBe('salt and pepper, two plus two equals four, rank number one');
  });

  it('reads long numbers sensibly', () => {
    expect(say('1,000,000 coins')).toBe('one million coins');
    expect(say('in 1999 and 2026, 2005')).toBe('in nineteen ninety-nine and twenty twenty-six, two thousand five');
    expect(say('pi is 3.14')).toBe('pi is three point one four');
    expect(say('code 007')).toBe('code zero zero seven');
    expect(sayNumbers('id 123456789012345').replace(/\s+/g, ' ').trim()).toBe('id one two three four five six seven eight nine zero one two three four five');
  });
});

describe('TTS cleanup: shouting', () => {
  it('reads all caps as words, keeps acronyms', () => {
    expect(unshout('WHY ARE YOU SO LOUD')).toBe('why are you so loud');
    expect(say('THE FBI IS HERE')).toBe('the FBI is here');
  });
});

describe('TTS pronunciations', () => {
  it('OctBot is built in; whole words, any case', () => {
    expect(say('I love OctBot!', { pronounce: compilePronunciations() })).toBe('I love ock bot!');
    expect(say('octbots and OCTBOT', { pronounce: compilePronunciations() })).toBe('octbots and ock bot');
  });

  it("a server's own words win over the built-ins, and phrases work", () => {
    const pronounce = compilePronunciations([{ word: 'octbot', as: 'octo bot' }, { word: 'Zylo', as: 'zy low' }, { word: 'nova prime', as: 'no va prime' }]);
    expect(say('ZYLO met OctBot and Nova  Prime', { pronounce })).toBe('zy low met octo bot and no va prime');
    expect(say('zylophone', { pronounce })).toBe('zylophone');
  });
});
