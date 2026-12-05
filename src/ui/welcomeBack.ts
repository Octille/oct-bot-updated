import { getCosmetic } from '../content/cosmetics';
import { veteranCosmetics, veteranInfo, veteranTiers, type VeteranTier } from '../content/veteran';
import type { IconKey } from '../content/icons';
import { embed } from '../lib/embeds';
import { icon, titleIcon } from '../lib/icons';
import { btn, ids, MAIN, NAV, row, type Payload } from './kit';
import { itemName } from '../content/items';
import { levelFromXp } from '../content/levels';
import { WELCOME_CHESTS, welcomeBackRules } from '../content/welcomeBack';
import { coins } from '../lib/format';
import { makeId } from '../lib/customId';
import { REWARD_LOCK_ACTIVE_DAYS, REWARD_LOCK_DAYS } from '../services/antiAlt';
import type { Profile } from '../services/economy';
import { inventoryOf } from '../services/items';
import type { Offer } from '../services/welcomeBack';

const KIND_LABEL = { title: 'Titles', badge: 'Badges', theme: 'Colour themes', frame: 'Card frames', background: 'Card backgrounds' } as const;

/**
 * The one-time message a player from the original bot sees on their first v3 command:
 * thanks, their tier, everything it unlocked, and a button to the Wardrobe.
 */
export function welcomeBackPayload(owner: string, tier: VeteranTier): Payload {
  const info = veteranInfo[tier];
  const unlocked = veteranCosmetics(tier).map(getCosmetic).filter((c) => !!c);
  const byKind = new Map<string, string[]>();
  for (const c of unlocked) byKind.set(c.kind, [...(byKind.get(c.kind) ?? []), c.kind === 'badge' ? `${icon(c.value as IconKey)} ${c.name.replace(' badge', '')}` : c.name]);
  const lower = veteranTiers.slice(0, veteranTiers.indexOf(tier));

  const e = embed('levels')
    .setTitle(`${titleIcon(info.badge as IconKey)} Welcome back, ${info.label}`)
    .setDescription([
      `**Thank you for playing the original OctBot.** ${info.blurb} OctBot has been rebuilt from scratch, and you're getting a set of cosmetics nobody else can ever earn.`,
      '',
      `Your tier: **${info.label}**${lower.length ? ` (includes ${lower.map((t) => veteranInfo[t].label).join(' and ')})` : ''}`,
      '',
      ...[...byKind].map(([kind, names]) => `**${KIND_LABEL[kind as keyof typeof KIND_LABEL]}:** ${names.join(' · ')}`),
      '',
      `Your ${info.label} badge is already showing next to your name. Change or hide any of it in the Wardrobe.`,
    ].join('\n'))
    .setFooter({ text: 'Never sold, never tradable, and gone for good after launch.' });
  return { embeds: [e], components: [row(btn(ids.nav(owner, 'c', 'wardrobe'), 'Equip now', MAIN))] };
}

/**
 * Welcome back (services/welcomeBack.ts): what the player kept (balance, level, badge, items) and the chest
 * waiting, with a Claim button. For a veteran's first visit, it comes after the cosmetics message above.
 */
export function welcomeChestPayload(owner: string, p: Profile, offer: Offer): Payload {
  const chest = WELCOME_CHESTS[offer.tier];
  const items = Object.values(inventoryOf(p)).reduce((a, q) => a + q, 0);
  const badge = p.cosmetics?.badge ? getCosmetic(p.cosmetics.badge) : null;
  const contents = [coins(chest.coins), ...Object.entries(chest.items).map(([id, q]) => `${q > 1 ? `${q}× ` : ''}${itemName(id)}`), chest.xpDays ? `+${Math.round(welcomeBackRules.xpBonus * 100)}% XP for ${chest.xpDays} days` : null].filter(Boolean).join(' + ');
  const e = embed('success')
    .setTitle(`${titleIcon('give')} ${offer.daysAway ? `Welcome back! You were away ${offer.daysAway} days` : 'Welcome back to OctBot'}`)
    .setDescription([
      'Everything you had is still here:',
      `${icon('currency')} **${coins(p.wallet + p.bank)}** · Level **${levelFromXp(p.account?.xp ?? 0).level}** · ${items} item${items === 1 ? '' : 's'}${badge ? ` · ${badge.name}` : ''}`,
      '',
      `**${chest.label}:** ${contents}`,
      offer.tier === 'veteran' ? null : `-# Chest coins and items can be spent right away, and sent to others after ${REWARD_LOCK_DAYS} days (or ${REWARD_LOCK_ACTIVE_DAYS} days playing).`,
      '-# New since you left: `/menu` shows what you can do right now.',
    ].filter((l) => l !== null).join('\n'));
  return { embeds: [e], components: [row(btn(makeId('wb', owner, 'claim'), 'Claim chest', MAIN), btn(ids.go(owner, 'menu'), 'Menu', NAV))] };
}
