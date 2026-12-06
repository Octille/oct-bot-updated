import { getCosmetic } from '../content/cosmetics';
import { getRecipe, type Recipe } from '../content/crafting';
import { getItem } from '../content/items';
import { findTool, nextTool } from '../content/tools';
import { EconomyError, UserError } from '../lib/errors';
import { apply, getProfile, type Profile } from './economy';
import { noteUse } from './commandStats';
import { unlockLevel } from './progression';
import { chainDone } from './townsfolk';
import { getNpc } from '../content/townsfolk';

/**
 * /craft (content/crafting.ts): coins plus materials for a tool (the next tier, like the shop), a
 * consumable or a craft-only cosmetic. One atomic update: the wallet and every material must still be
 * there, so nothing can be crafted twice from the same materials.
 */
export interface Need { id: string; name: string; have: number; need: number }

export function needsOf(p: Pick<Profile, 'inventory'>, r: Recipe, qty = 1): Need[] {
  const inv = (p.inventory ?? {}) as Record<string, number>;
  return Object.entries(r.needs).map(([id, n]) => ({ id, name: getItem(id)?.name ?? id, have: inv[id] ?? 0, need: n * qty }));
}

export function outputName(r: Recipe): string {
  if (r.kind === 'tool') return findTool(r.slot!, r.output)?.name ?? r.output;
  if (r.kind === 'cosmetic') return getCosmetic(r.output)?.name ?? r.output;
  return getItem(r.output)?.name ?? r.output;
}

/** Why this recipe can't be crafted now (null if it can). Materials and coins aside. */
export function craftBlock(p: Profile, r: Recipe): string | null {
  if (r.kind === 'tool') {
    const current = p.tools?.[r.slot!]?.id ?? null;
    const next = nextTool(r.slot!, current);
    if (current === r.output || (!next && current)) return 'You have this one or better.';
    if (next?.id !== r.output) return `Craft or buy the ${next?.name ?? 'tier below'} first.`;
    if (unlockLevel(p) < next.level) return `Needs adventurer level ${next.level}.`;
  }
  if (r.learnedFrom && !chainDone(p, r.learnedFrom)) return `Learn it from ${getNpc(r.learnedFrom)?.name ?? 'the townsfolk'} first (/menu › Quests & townsfolk).`;
  if (r.kind === 'cosmetic' && ((p.cosmetics?.owned ?? []) as string[]).includes(r.output)) return 'You already have it.';
  return null;
}

export async function craft(userId: string, recipeId: string, qty = 1, guildId?: string | null): Promise<{ recipe: Recipe; qty: number; profile: Profile }> {
  const r = getRecipe(recipeId);
  if (!r) throw new UserError("I don't know that recipe.");
  if (r.kind !== 'consumable') qty = 1;
  if (!Number.isInteger(qty) || qty < 1 || qty > 25) throw new UserError('You can craft 1 to 25 at a time.');
  const p = await getProfile(userId);
  const block = craftBlock(p, r);
  if (block) throw new UserError(block);
  const missing = needsOf(p, r, qty).filter((n) => n.have < n.need);
  if (missing.length) throw new UserError(`Not enough materials: ${missing.map((n) => `${n.need - n.have} more ${n.name}`).join(', ')}.`);
  const coins = r.coins * qty;
  if (p.wallet < coins) throw new UserError(`You need ₪${coins.toLocaleString('en-US')} in your wallet.`);

  const items: Record<string, number> = Object.fromEntries(Object.entries(r.needs).map(([id, n]) => [id, -n * qty]));
  let profile: Profile;
  try {
    if (r.kind === 'tool') {
      const tool = findTool(r.slot!, r.output)!;
      const current = p.tools?.[r.slot!]?.id ?? null;
      profile = await apply(userId, {
        wallet: -coins, items, inc: { 'stats.crafted': 1 },
        set: { [`tools.${r.slot}.id`]: tool.id, [`tools.${r.slot}.durability`]: tool.durability },
        where: { [`tools.${r.slot}.id`]: current },
      }, { source: 'craft', meta: { recipe: r.id } });
    } else if (r.kind === 'consumable') {
      items[r.output] = (items[r.output] ?? 0) + qty;
      profile = await apply(userId, { wallet: -coins, items, inc: { 'stats.crafted': qty } }, { source: 'craft', meta: { recipe: r.id, qty } });
    } else {
      profile = await apply(userId, {
        wallet: -coins, items, inc: { 'stats.crafted': 1 },
        addToSet: { 'cosmetics.owned': [r.output] },
        where: { 'cosmetics.owned': { $ne: r.output } },
      }, { source: 'craft', meta: { recipe: r.id } });
    }
  } catch (err) {
    if (err instanceof EconomyError) throw new UserError('Something changed while crafting (wallet, materials or tool). Nothing was used; try again.');
    throw err;
  }
  noteUse(`craft.${r.kind}`, { userId, guildId });
  noteUse(`craft.${r.id}`, { userId, guildId });
  return { recipe: r, qty, profile };
}
