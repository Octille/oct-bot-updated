import { loreOf } from '../content/lore';
import { baseOfShiny, isBookItem, livePages } from '../content/collection';
import { getItem } from '../content/items';
import { pageProgress, pendingRewards, type BookSource } from '../game/collection';
import { icon } from '../lib/icons';
import { coins } from '../lib/format';
import { apply, getProfile, type Profile } from './economy';
import { EconomyError } from '../lib/errors';
import { noteUse } from './commandStats';

/**
 * Pays completed collection book sets and page steps (content/collection.ts): coins and set titles,
 * once each, in one atomic update. Runs after every activity (ui/next.ts afterAction) and when the book
 * is opened, so rewards from the backfill pay out the next time a player plays.
 * Returns the lines to show, or [] if nothing was due.
 */
export async function claimBookRewards(userId: string, profile?: Profile, guildId?: string | null): Promise<string[]> {
  const p = profile ?? await getProfile(userId);
  const due = pendingRewards(p);
  if (!due.coins && !due.sets.length) return [];
  try {
    await apply(userId, {
      wallet: due.coins || undefined,
      addToSet: {
        'book.sets': due.sets.map((s) => s.id),
        'book.steps': due.steps.map((s) => s.key),
        fishdexRewards: due.fishSteps.map((s) => s.percent),
        'cosmetics.owned': due.sets.map((s) => s.title),
      },
      // Each reward only once, even if two commands finish at the same moment
      where: {
        ...(due.sets.length ? { 'book.sets': { $nin: due.sets.map((s) => s.id) } } : {}),
        ...(due.steps.length ? { 'book.steps': { $nin: due.steps.map((s) => s.key) } } : {}),
        ...(due.fishSteps.length ? { fishdexRewards: { $nin: due.fishSteps.map((s) => s.percent) } } : {}),
      },
    }, { source: 'collection', meta: { sets: due.sets.map((s) => s.id), steps: due.steps.map((s) => s.key), fish: due.fishSteps.map((s) => s.percent) } });
  } catch (err) {
    if (err instanceof EconomyError && err.code === 'CONFLICT') return [];
    throw err;
  }
  // Counted (numbers only): sets completed and whole pages completed
  const pagesDone = [...due.steps, ...due.fishSteps].filter((x) => x.percent === 100).length;
  for (let n = 0; n < due.sets.length; n++) noteUse('book.set', { userId, guildId });
  for (let n = 0; n < pagesDone; n++) noteUse('book.page', { userId, guildId });
  return [
    ...due.sets.map((s) => `${icon('success')} **Set complete: ${s.name}!** +${coins(s.coins)} and the title **${s.titleName}** (equip it in /wardrobe).`),
    ...due.steps.map((s) => `${icon('success')} **${s.page.title} page ${s.percent}% found!** +${coins(s.coins)}${s.percent === 100 && s.page.luckFor ? ' and **+1 luck** for good.' : ''}`),
    ...due.fishSteps.map((s) => `${icon('success')} **Fish page ${s.percent}% found!** +${coins(s.coins)}${s.percent === 100 ? ' and **+1 luck** for good.' : ''}`),
  ];
}

/**
 * The book line for a find: "New in your book" with the page count, and a shiny note. `before` is the
 * profile from before the find. Counts shinies found (a number only).
 */
export function findLine(before: BookSource, itemId: string, userId: string, guildId?: string | null): string | null {
  const base = baseOfShiny(itemId) ?? itemId;
  if (!isBookItem(base)) return null;
  const shiny = base !== itemId;
  if (shiny) noteUse('book.shiny', { userId, guildId });
  const isNew = !(before.book?.found ?? []).includes(base);
  if (isNew && ((before.book as { wish?: string[] } | undefined)?.wish ?? []).includes(base)) noteUse('wishlist.hit', { userId, guildId });
  const page = livePages().find((pg) => pg.items.includes(base))!;
  const after = { book: { ...before.book, found: [...(before.book?.found ?? []), base] } };
  const { found, total } = pageProgress(after, page);
  const parts = [
    shiny ? `✨ **Shiny!** A ${getItem(itemId)?.name ?? 'shiny'}: about 1 in 256 are, and it sells for 5×.` : null,
    isNew ? `📖 **New in your book!** ${page.title} ${found}/${total}` : null,
    // Lore (content/lore.ts) for rare-or-better finds, the first time
    isNew && loreOf(base) ? `-# *${loreOf(base)}*` : null,
    // Book wishlist (services/wishlist.ts): a hit on the find itself
    isNew && ((before.book as { wish?: string[] } | undefined)?.wish ?? []).includes(base) ? '⭐ **On your wishlist!**' : null,
  ].filter(Boolean);
  return parts.length ? parts.join('\n') : null;
}
