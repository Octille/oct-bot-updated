import { musicRules } from '../content/music';

/**
 * One budget for panel edits (musicRules.panelEditsPerSecond, 5 a second across all servers).
 *
 * Music panels come first and behave exactly as before: every panelRefreshMs the ticker picks up to
 * cap panels and edits them one per slot (planMusicTick). Karaoke panels (music/karaoke.ts) only get
 * the time after that burst, one edit per slot, at most one per server every minGapMs, and never in
 * the last slot before the next tick. So karaoke can never delay a music edit; when many music panels
 * are due, karaoke simply updates less often.
 */
export const budgetRules = {
  /** Time between two edits (5 a second). */
  slotMs: 1000 / musicRules.panelEditsPerSecond,
  /** Music panel edits per tick. */
  musicCap: Math.floor(musicRules.panelEditsPerSecond * (musicRules.panelRefreshMs / 1000)),
  /** A karaoke panel is edited at most this often. */
  karaokeMinGapMs: 2_000,
} as const;

/**
 * Which music panels to refresh this tick, and when (ms after the tick): least recently edited first,
 * so with more playing servers than the cap allows, every panel still moves along in turn.
 */
export function planMusicTick(candidates: { guildId: string; lastEdit: number }[], cap: number = budgetRules.musicCap): { guildId: string; at: number }[] {
  return [...candidates].sort((a, b) => a.lastEdit - b.lastEdit).slice(0, Math.max(0, cap)).map((c, i) => ({ guildId: c.guildId, at: i * budgetRules.slotMs }));
}

/** The current tick's window: when it started, when its music edits are done, and the next free karaoke slot. */
export class EditBudget {
  private windowStart = 0;
  private musicEnd = 0;
  private nextFree = 0;

  /** The ticker planned `musicEdits` edits starting `now`. */
  noteMusicTick(now: number, musicEdits: number): void {
    this.windowStart = now;
    this.musicEnd = now + musicEdits * budgetRules.slotMs;
    this.nextFree = Math.max(this.nextFree, this.musicEnd);
  }

  /** Whether a karaoke panel last edited at `lastEdit` may be edited now (takes the slot if so). */
  takeKaraokeSlot(now: number, lastEdit: number): boolean {
    if (now - lastEdit < budgetRules.karaokeMinGapMs) return false;
    if (now < this.musicEnd || now < this.nextFree) return false;
    // Keep the slot before the next tick free: the music burst starts right then
    if (this.windowStart && now >= this.windowStart + musicRules.panelRefreshMs - budgetRules.slotMs) return false;
    this.nextFree = now + budgetRules.slotMs;
    return true;
  }
}

export const editBudget = new EditBudget();
