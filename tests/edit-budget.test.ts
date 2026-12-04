import { describe, expect, it } from 'vitest';
import { budgetRules, EditBudget, planMusicTick } from '../src/music/editBudget';
import { musicRules } from '../src/content/music';

/** What the music ticker did before karaoke (the old refreshTick): least recently edited first, one edit every 200 ms, at most 75. */
function oldTick(candidates: { guildId: string; lastEdit: number }[]) {
  const cap = Math.floor(musicRules.panelEditsPerSecond * (musicRules.panelRefreshMs / 1000));
  const gap = 1000 / musicRules.panelEditsPerSecond;
  return [...candidates].sort((a, b) => a.lastEdit - b.lastEdit).slice(0, cap).map((c, i) => ({ guildId: c.guildId, at: i * gap }));
}

describe('shared panel edit budget', () => {
  it('music panels: exactly the same schedule as before karaoke existed', () => {
    for (const n of [0, 1, 5, 75, 76, 200]) {
      const cands = Array.from({ length: n }, (_, i) => ({ guildId: `g${i}`, lastEdit: (i * 7919) % 1000 }));
      expect(planMusicTick(cands)).toEqual(oldTick(cands));
    }
    expect(budgetRules.musicCap).toBe(75);
    expect(budgetRules.slotMs).toBe(200);
  });

  it('karaoke never edits while music edits are being sent, nor in the slot before the next tick', () => {
    const b = new EditBudget();
    const t0 = 1_000_000;
    b.noteMusicTick(t0, 10); // music edits at t0 … t0+1800
    for (let t = t0; t < t0 + 10 * 200; t += 50) expect(b.takeKaraokeSlot(t, 0)).toBe(false);
    expect(b.takeKaraokeSlot(t0 + 2000, 0)).toBe(true);
    expect(b.takeKaraokeSlot(t0 + 2100, 0)).toBe(false); // the next slot is 200 ms later (5 a second overall)
    expect(b.takeKaraokeSlot(t0 + 2200, 0)).toBe(true);
    expect(b.takeKaraokeSlot(t0 + 15_000 - 100, 0)).toBe(false); // right before the next music burst
  });

  it('a karaoke panel is edited at most every 2 s; a full music tick leaves karaoke the rest of the window', () => {
    const b = new EditBudget();
    const t0 = 2_000_000;
    b.noteMusicTick(t0, 0);
    expect(b.takeKaraokeSlot(t0, t0 - 1_000)).toBe(false); // edited 1 s ago
    expect(b.takeKaraokeSlot(t0, t0 - 2_000)).toBe(true);
    b.noteMusicTick(t0 + 15_000, 75); // the busiest tick: 75 music edits take 15 s minus a slot
    for (let t = t0 + 15_000; t < t0 + 30_000; t += 100) expect(b.takeKaraokeSlot(t, 0)).toBe(false);
  });

  it('over any second, music + karaoke stay within 5 edits', () => {
    const b = new EditBudget();
    const t0 = 3_000_000;
    const music = planMusicTick(Array.from({ length: 20 }, (_, i) => ({ guildId: `m${i}`, lastEdit: i }))).map((m) => t0 + m.at);
    b.noteMusicTick(t0, music.length);
    const karaoke: number[] = [];
    const last = new Map<string, number>();
    for (let t = t0; t < t0 + 15_000; t += 10) {
      for (const g of ['k1', 'k2', 'k3', 'k4', 'k5', 'k6', 'k7']) {
        if (b.takeKaraokeSlot(t, last.get(g) ?? 0)) {
          last.set(g, t);
          karaoke.push(t);
        }
      }
    }
    const all = [...music, ...karaoke].sort((x, y) => x - y);
    for (const t of all) expect(all.filter((x) => x >= t && x < t + 1000).length).toBeLessThanOrEqual(5);
    expect(karaoke.length).toBeGreaterThan(0);
  });
});
