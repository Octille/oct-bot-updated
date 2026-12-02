import type { BaseMessageOptions } from 'discord.js';
import { isWinter, winterRules, winterShop } from '../content/winter';
import { makeId } from '../lib/customId';
import { embed } from '../lib/embeds';
import { icon, titleIcon } from '../lib/icons';
import { btn, MAIN, NAV, row } from './kit';

export interface WinterView { userId: string; snowflakes: number; owned: string[]; note?: string }

/** /winter: the event, your snowflakes, and the shop (closed after the event). */
export function winterScreen(v: WinterView, now = new Date()): BaseMessageOptions {
  const active = isWinter(now);
  const ends = Math.floor(winterRules.end.getTime() / 1000);
  const starts = Math.floor(winterRules.start.getTime() / 1000);
  const shop = winterShop.map((e) => {
    const owned = e.kind === 'cosmetic' && v.owned.includes(e.id);
    return `${owned ? icon('success') : '❄️'} **${e.name}** · ${e.price} snowflakes${owned ? ' · owned' : ''}`;
  });
  const lines = [
    v.note ? `${v.note}\n` : null,
    active ? `**Winter event:** ends <t:${ends}:R> (<t:${ends}:D>). Its cosmetics never come back.`
      : now.getTime() < winterRules.start.getTime() ? `**Winter event:** starts <t:${starts}:R>.` : '**The winter event is over.** Thanks for playing! The shop is closed for good.',
    `**Your snowflakes:** ${v.snowflakes}`,
    '',
    ...shop,
    '',
    `-# Snowflakes: snowflake drops in drop channels (up to ${winterRules.dailyGrabCap} a day), +${winterRules.dailyBonus} with every /daily, and the Frost Giant raid. Gift Crates can't be traded.`,
  ];
  const buttons = active ? winterShop.map((e) => {
    const owned = e.kind === 'cosmetic' && v.owned.includes(e.id);
    const short = e.kind === 'item' ? 'Gift Crate' : e.id.startsWith('title') ? 'Title' : e.id.startsWith('badge') ? 'Badge' : 'Background';
    return btn(makeId('wt', v.userId, 'buy', e.id), owned ? `${short} · owned` : `${short} · ${e.price} ❄`, owned || v.snowflakes < e.price ? NAV : MAIN, { disabled: owned || v.snowflakes < e.price });
  }) : [];
  return {
    embeds: [embed('events').setTitle(`${titleIcon('badge_winter')} Winter 2026`).setDescription(lines.filter((l) => l !== null).join('\n'))],
    components: buttons.length ? [row(...buttons)] : [],
    allowedMentions: { parse: [] },
  };
}
