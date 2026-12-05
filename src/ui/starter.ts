import { itemName } from '../content/items';
import { STARTER_STEPS, type StarterStep } from '../content/starter';
import { REWARD_LOCK_ACTIVE_DAYS, REWARD_LOCK_DAYS } from '../services/antiAlt';
import type { StarterNote } from '../services/starter';
import { makeId } from '../lib/customId';
import { embed } from '../lib/embeds';
import { coins } from '../lib/format';
import { icon } from '../lib/icons';
import { btn, ids, MAIN, NAV, row, type Payload } from './kit';

/** "₪1,000", "a Common Crate". */
export function rewardText(r: StarterStep['reward']): string {
  return [r.wallet ? coins(r.wallet) : null, ...Object.entries(r.items ?? {}).map(([id, q]) => (q === 1 ? `a ${itemName(id)}` : `${q}× ${itemName(id)}`))].filter(Boolean).join(' + ');
}

/** For the menu card: "₪1,000 · ₪1,500 · a Common Crate · ₪2,000". */
export function starterRewardLine(): string {
  return STARTER_STEPS.map((s) => rewardText(s.reward)).join(' · ');
}

const LOCK_NOTE = `-# Starter rewards can be spent right away, and sent to others after ${REWARD_LOCK_DAYS} days (or ${REWARD_LOCK_ACTIVE_DAYS} days playing).`;

/** The private note under a command: the step to do next, or the step just done and its reward. */
export function starterPayload(owner: string, note: StarterNote): Payload {
  const total = STARTER_STEPS.length;
  const skip = btn(makeId('start', owner, 'skip'), 'Skip', NAV);
  if (note.kind === 'start') {
    return {
      embeds: [embed('success').setDescription(`**Getting started 1/${total}:** ${note.next.ask}\n-# Each step pays: ${starterRewardLine()}.`)],
      components: [row(btn(ids.go(owner, note.next.command), `Go: /${note.next.command}`, MAIN), skip)],
    };
  }
  if (!note.next) {
    return {
      embeds: [embed('success').setDescription([
        `${icon('success')} **Getting started done!** +${rewardText(note.reward)}`,
        'Keep going: daily and weekly `/quests` pay well, and `/menu` shows everything ready to do.',
        LOCK_NOTE,
      ].join('\n'))],
      components: [row(btn(ids.go(owner, 'quests'), 'Quests', MAIN), btn(ids.go(owner, 'menu'), 'Menu', NAV))],
    };
  }
  return {
    embeds: [embed('success').setDescription([`${icon('success')} **Getting started ${note.step}/${total}** +${rewardText(note.reward)}`, `Next: ${note.next.ask}`, LOCK_NOTE].join('\n'))],
    components: [row(btn(ids.go(owner, note.next.command), `Go: /${note.next.command}`, MAIN), skip)],
  };
}
