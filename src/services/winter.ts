import { winterShop, isWinter } from '../content/winter';
import { EconomyError, UserError } from '../lib/errors';
import { apply, getProfile } from './economy';

/** Buys from the snowflake shop: snowflakes out, the item or cosmetic in, in one update. */
export async function buyWinter(userId: string, id: string, now = new Date()): Promise<string> {
  if (!isWinter(now)) throw new UserError('The winter event is over: the snowflake shop is closed for good.');
  const entry = winterShop.find((e) => e.id === id);
  if (!entry) throw new UserError("That isn't in the snowflake shop.");
  try {
    if (entry.kind === 'item') {
      await apply(userId, { items: { snowflake: -entry.price, [entry.id]: 1 } }, { source: 'winter.shop', meta: { id } });
    } else {
      if ((await getProfile(userId)).cosmetics?.owned?.includes(entry.id)) throw new UserError(`You already have the ${entry.name}.`);
      // A cosmetic once: only if they don't own it yet (the guard also covers two clicks at once)
      await apply(userId, { items: { snowflake: -entry.price }, addToSet: { 'cosmetics.owned': [entry.id] }, where: { 'cosmetics.owned': { $ne: entry.id } } }, { source: 'winter.shop', meta: { id } });
    }
  } catch (err) {
    if (err instanceof EconomyError && err.code === 'INSUFFICIENT_ITEMS') throw new UserError(`You need ${entry.price} snowflakes for the ${entry.name}.`);
    if (err instanceof EconomyError && err.code === 'CONFLICT') throw new UserError(`You already have the ${entry.name}.`);
    throw err;
  }
  return entry.kind === 'item' ? `Bought a **${entry.name}**. Open it from your inventory.` : `Bought the **${entry.name}**. Equip it in the Wardrobe (\`/menu\` → Wardrobe).`;
}
