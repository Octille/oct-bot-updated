import { coins } from '../lib/format';
import { embed } from '../lib/embeds';
import { buttonIcon, icon, titleIcon } from '../lib/icons';
import { ANYONE, makeId } from '../lib/customId';
import { itemName } from '../content/items';
import { btn, MAIN, row, type Payload } from './kit';

type Prize = { coins: number; item?: string | null; qty?: number | null };
const prize = (d: Prize) => (d.item ? ((d.qty ?? 1) > 1 ? `**${d.qty} ${itemName(d.item)}s**` : `a **${itemName(d.item)}**`) : `**${coins(d.coins)}**`);

export function dropView(d: Prize & { _id: unknown; expiresAt: Date }): Payload {
  return {
    embeds: [embed('events').setTitle(`${titleIcon('drop')} A drop!`).setDescription(`Something fell from the sky: ${prize(d)}. First to grab it keeps it.\n-# Gone <t:${Math.floor(d.expiresAt.getTime() / 1000)}:R>.`)],
    components: [row(btn(makeId('dg', ANYONE, String(d._id)), 'Grab it', MAIN, { emoji: buttonIcon('drop') }))],
  };
}

export function droppedView(d: Prize, userId: string, wish = false): Payload {
  return { embeds: [embed('success').setTitle(`${titleIcon('drop')} Grabbed`).setDescription(`${icon('success')} <@${userId}> grabbed ${prize(d)}.${wish ? '\n⭐ **On their wishlist!**' : ''}`)], components: [] };
}

export function expiredDropView(d: Prize): Payload {
  return { embeds: [embed('warning').setTitle(`${titleIcon('drop')} Gone`).setDescription(`${icon('warning')} Nobody grabbed ${prize(d)} in time.`)], components: [] };
}
