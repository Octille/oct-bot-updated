import type { ButtonBuilder } from 'discord.js';
import { getItem } from '../content/items';
import { isWinter } from '../content/winter';
import { CHAIN_DONE, npcs } from '../content/townsfolk';
import { expeditionState } from '../services/expeditions';
import { plotsOf } from '../services/garden';
import { questDone, questSet } from '../services/quests';
import { chainOf } from '../services/townsfolk';
import { wishInReach, whereText } from '../services/wishlist';
import { makeId } from '../lib/customId';
import { btn, fit, NAV, MAIN, type ScreenCtx } from './kit';

/**
 * The journal (RPG Phase 1): /menu's "Today" list. Each goal is one line and, for the first five, one
 * button: someone with a word for you, quests to claim, ready crops, the pet back, this week's raid, the
 * winter event, the next townsfolk step, wishlist items in reach. Taps are counted (journal.tap.<goal>).
 */
export interface Goal {
  id: string;
  line: string;
  button: ButtonBuilder | null;
}

export function journalGoals(ctx: ScreenCtx, now = new Date()): Goal[] {
  const p = ctx.profile;
  const o = ctx.owner;
  const goals: Goal[] = [];
  // Every goal button carries `j.<goal>`, so taps are counted (ui/handlers.ts)
  const stamp = Math.floor(now.getTime() / 1000).toString(36);
  const nav = (goal: string, path: string) => makeId('ui', o, 'h', path, `j.${goal}`);
  const go = (goal: string, target: string) => makeId('go', o, target, stamp, `j.${goal}`);

  // Townsfolk with a finished step: talk to them
  for (const n of npcs) {
    const c = chainOf(p, n.id);
    if (c.claimable) goals.push({ id: `talk.${n.id}`, line: `**${n.name} wants a word**`, button: btn(nav('talk', `adv.${n.id}`), fit(`Talk to ${n.name}`), MAIN) });
  }
  const claim = (['daily', 'weekly'] as const).reduce((k, s) => k + questSet(p, s).list.filter((q) => !q.claimed && questDone(p, q)).length, 0);
  if (claim) goals.push({ id: 'quests', line: `**${claim} quest${claim === 1 ? '' : 's'} to claim**`, button: btn(nav('quests', 'quests.daily'), 'Claim quests', MAIN) });
  const ready = [...plotsOf(p, now.getTime()), ...plotsOf(p, now.getTime(), 'tide')].filter((x) => x.state === 'ready' || x.state === 'wilted').length;
  if (ready) goals.push({ id: 'garden', line: `**${ready} crop${ready === 1 ? '' : 's'} ready** in your garden`, button: btn(nav('garden', 'garden'), 'Harvest', MAIN) });
  if (expeditionState(p, now.getTime()) === 'back') goals.push({ id: 'pet', line: '**Your pet is back** from its trip', button: btn(nav('pet', 'pet'), 'Pet', MAIN) });
  if (ctx.raid && ctx.raid.hp > 0) goals.push({ id: 'raid', line: `**Raid this week:** ${ctx.raid.name} (${Math.round((ctx.raid.hp / ctx.raid.maxHp) * 100)}% left)`, button: btn(go('raid', 'raid'), 'Raid', NAV) });
  if (isWinter(now)) goals.push({ id: 'winter', line: '**The winter event is on**', button: btn(go('winter', 'winter'), 'Winter', NAV) });

  // The next step of each chain you've started (or Oct's, while the prologue runs)
  for (const n of npcs) {
    const c = chainOf(p, n.id);
    if (!c.current || c.claimable) continue;
    // Oct's steps 1–4 are getting started, shown in its own card
    if (n.id === 'oct' && c.step < 5) continue;
    const target = c.current.activity ?? (n.id === 'oct' ? 'map' : null);
    goals.push({
      id: `step.${n.id}`,
      line: `${n.name}: ${c.current.task}${c.target > 1 ? ` (${c.progress}/${c.target})` : ''}`,
      button: target ? btn(go('step', target), fit(target === 'map' ? 'Open the map' : `${n.name}: ${target}`), NAV) : null,
    });
  }
  // Nobody met yet (and the prologue's done): meet the townsfolk
  const unmet = npcs.filter((n) => n.id !== 'oct' && chainOf(p, n.id).step === 0);
  if (unmet.length && chainOf(p, 'oct').step >= CHAIN_DONE) {
    goals.push({ id: 'meet', line: `${unmet.map((n) => n.name).join(', ')} ${unmet.length === 1 ? 'wants' : 'want'} to meet you`, button: btn(nav('meet', 'adv'), 'Townsfolk', NAV) });
  }
  for (const id of wishInReach(p).slice(0, 2)) {
    goals.push({ id: 'wish', line: `Wishlist: **${getItem(id)?.name ?? id}** turns up in ${whereText(id, true)}`, button: null });
  }
  // Finished chains: their shortcut (go to the activity)
  for (const n of npcs) {
    if (!n.shortcut || chainOf(p, n.id).step < CHAIN_DONE) continue;
    goals.push({ id: `short.${n.id}`, line: '', button: btn(go('shortcut', n.shortcut.activity), n.shortcut.label, NAV) });
  }
  return goals;
}

