import { bookLuckCap, bookPages, bookSets, isBookItem, livePages, shinyId, shinyRules, type BookPage, type BookSet, type PageId } from '../content/collection';
import { isActive, type Boosts } from './boosts';
import { chance, defaultRng, type Rng } from '../lib/rng';

/** What the book needs from a profile. */
export interface BookSource {
  book?: { found?: string[]; shiny?: string[]; sets?: string[]; steps?: string[] } | null;
  fishdexRewards?: number[] | null;
  boosts?: Boosts;
}

export interface PageProgress { page: BookPage; found: number; total: number; shiny: number; complete: boolean }

export function pageProgress(p: BookSource, page: BookPage): PageProgress {
  const found = new Set(p.book?.found ?? []);
  const shiny = new Set(p.book?.shiny ?? []);
  const n = page.items.filter((id) => found.has(id)).length;
  return { page, found: n, total: page.items.length, shiny: page.items.filter((id) => shiny.has(id)).length, complete: n === page.items.length && n > 0 };
}

/** Found / total across all live pages (the profile card's "Book" tile). */
export function bookTotals(p: BookSource): { found: number; total: number } {
  return livePages().map((pg) => pageProgress(p, pg)).reduce((a, x) => ({ found: a.found + x.found, total: a.total + x.total }), { found: 0, total: 0 });
}

export function setComplete(p: BookSource, set: BookSet): boolean {
  const found = new Set(p.book?.found ?? []);
  return set.items.every((id) => found.has(id));
}

/** A step is reached when found ≥ ceil(percent × page size), like the fishdex. */
export const stepReached = (found: number, total: number, percent: number): boolean => total > 0 && found >= Math.ceil((percent / 100) * total);

export interface PendingRewards {
  sets: BookSet[];
  /** Steps other than the fish page's, as `<page>:<percent>`. */
  steps: { key: string; page: BookPage; percent: number; coins: number }[];
  /** Fish page steps (the fishdex rewards). */
  fishSteps: { percent: number; coins: number }[];
  coins: number;
}

/** Completed sets and reached steps that haven't been paid yet. */
export function pendingRewards(p: BookSource): PendingRewards {
  const sets = bookSets.filter((s) => !(p.book?.sets ?? []).includes(s.id) && setComplete(p, s));
  const steps: PendingRewards['steps'] = [];
  const fishSteps: PendingRewards['fishSteps'] = [];
  for (const page of livePages()) {
    const { found, total } = pageProgress(p, page);
    for (const st of page.steps) {
      if (!stepReached(found, total, st.percent)) continue;
      if (page.id === 'fish') {
        if (!(p.fishdexRewards ?? []).includes(st.percent)) fishSteps.push(st);
      } else {
        const key = `${page.id}:${st.percent}`;
        if (!(p.book?.steps ?? []).includes(key)) steps.push({ key, page, percent: st.percent, coins: st.coins });
      }
    }
  }
  const coins = sets.reduce((a, s) => a + s.coins, 0) + steps.reduce((a, s) => a + s.coins, 0) + fishSteps.reduce((a, s) => a + s.coins, 0);
  return { sets, steps, fishSteps, coins };
}

/** +1 luck in an activity whose book page is complete (at most +3 in total across pages). */
export function bookLuck(p: BookSource, activity: 'fish' | 'hunt' | 'dig'): number {
  const complete = bookPages.filter((pg) => pg.luckFor && pg.items.length && pageProgress(p, pg).complete);
  const ranked = complete.slice(0, bookLuckCap);
  return ranked.some((pg) => pg.luckFor === activity) ? 1 : 0;
}

/**
 * Turns a find into its shiny version: 1 in 256 in the first area, better in higher areas
 * (content/skills.ts), and at least 1 in 200 with a Luck Potion.
 */
export function rollShiny(itemId: string, p: BookSource, rng: Rng = defaultRng, areaChance: number = shinyRules.chance): string {
  if (!isBookItem(itemId)) return itemId;
  const lucky = !!p.boosts && isActive(p.boosts, 'luck');
  return chance(lucky ? Math.max(areaChance, shinyRules.luckyChance) : areaChance, rng) ? shinyId(itemId) : itemId;
}

export const pageById = (id: string): BookPage | undefined => bookPages.find((p) => p.id === (id as PageId));
