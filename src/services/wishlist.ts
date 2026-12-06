import { BOOK_ITEMS } from '../content/collection';
import { treasures } from '../content/digging';
import { fishSpecies } from '../content/fishing';
import { animals } from '../content/hunting';
import { getItem } from '../content/items';
import { allGems } from '../content/mining';
import { areas, skillInfo, type SkillId } from '../content/skills';
import { areaLock } from '../game/skills';
import { UserError } from '../lib/errors';
import { User } from '../models/User';
import { noteUse } from './commandStats';
import { getProfile, type Profile } from './economy';

/**
 * Book wishlist (RPG Phase 1): mark up to 5 book items you haven't found. A result in an area where one
 * can turn up says so, and the journal shows where each one lives. Wishlist DMs (the item turning up in
 * the shop or a drop) wait for the privacy policy line (docs/RPG-PHASE1.md), so there are none yet.
 */
export const MAX_WISH = 5;

/** Where an item can be found by an activity: its area (area-1 finds turn up in every area). */
export function whereFound(itemId: string): { skill: SkillId; tier: number } | null {
  const fish = fishSpecies.find((f) => f.id === itemId);
  if (fish) return { skill: 'fish', tier: fish.area ?? 1 };
  const animal = animals.find((a) => a.id === itemId);
  if (animal) return { skill: 'hunt', tier: animal.area ?? 1 };
  const gem = allGems.find((g) => g.itemId === itemId);
  if (gem) return { skill: 'mine', tier: gem.area };
  const treasure = treasures.find((t) => t.id === itemId);
  if (treasure) return { skill: 'dig', tier: treasure.area ?? 1 };
  return null;
}

/** "River (Fishing)" or "/garden, /search…" for items no area gives. */
export function whereText(itemId: string, plain = false): string {
  const w = whereFound(itemId);
  if (!w) return 'other activities (see /iteminfo)';
  const a = areas[w.skill][w.tier - 1]!;
  return `${plain ? '' : `${a.emoji} `}${a.name} (${skillInfo[w.skill].name}${w.tier === 1 ? ', every area' : ''})`;
}

export function wishlistOf(p: Pick<Profile, 'book'>): string[] {
  return ((p.book?.wish ?? []) as string[]).filter((id) => !((p.book?.found ?? []) as string[]).includes(id));
}

/** Wishlist items that can turn up in this activity's area. */
export function wishHere(p: Pick<Profile, 'book'>, skill: string, tier: number): string[] {
  return wishlistOf(p).filter((id) => {
    const w = whereFound(id);
    return w && w.skill === skill && (w.tier === 1 || w.tier === tier);
  });
}

/** The line under an activity result when a wishlist item can turn up here. */
export function wishNote(p: Pick<Profile, 'book' | 'areas'>, activity: string): string | null {
  if (!(activity in areas)) return null;
  const tier = Math.min(5, Math.max(1, (p.areas as Record<string, number> | undefined)?.[activity] ?? 1));
  const here = wishHere(p, activity, tier);
  return here.length ? `-# ⭐ On your wishlist, and it can turn up here: ${here.map((id) => `**${getItem(id)?.name ?? id}**`).join(', ')}` : null;
}

/** Wishlist items whose area you can reach now (the journal's "in reach" goal). */
export function wishInReach(p: Profile): string[] {
  return wishlistOf(p).filter((id) => {
    const w = whereFound(id);
    return w && !areaLock(p, w.skill, w.tier);
  });
}

export async function addWish(userId: string, itemId: string, guildId?: string | null): Promise<void> {
  const base = itemId.replace(/_s$/, '');
  if (!BOOK_ITEMS.includes(base)) throw new UserError("That isn't in the collection book.");
  const p = await getProfile(userId);
  if (((p.book?.found ?? []) as string[]).includes(base)) throw new UserError("You've already found that one.");
  const list = wishlistOf(p);
  if (list.includes(base)) return;
  if (list.length >= MAX_WISH) throw new UserError(`Your wishlist is full (${MAX_WISH}). Remove one first.`);
  // Found items drop off the list first, so the 5 are all still missing
  const found = ((p.book?.found ?? []) as string[]);
  await User.updateOne({ _id: userId }, { $pull: { 'book.wish': { $in: found } } });
  const res = await User.updateOne(
    { _id: userId, [`book.wish.${MAX_WISH - 1}`]: { $exists: false } },
    { $addToSet: { 'book.wish': base } },
  );
  if (!res.modifiedCount) throw new UserError(`Your wishlist is full (${MAX_WISH}). Remove one first.`);
  noteUse('wishlist.add', { userId, guildId });
}

export async function removeWish(userId: string, itemId: string): Promise<void> {
  await User.updateOne({ _id: userId }, { $pull: { 'book.wish': itemId } });
}
