import { withItemArt } from '../../lib/itemArt';
import { getCosmetic } from '../../content/cosmetics';
import { getRecipe } from '../../content/crafting';
import { skillInfo } from '../../content/skills';
import { STARTER_STEPS } from '../../content/starter';
import { CHAIN_DONE, CHAIN_LENGTH, getNpc, npcs, type ChainStep, type Npc, type NpcId } from '../../content/townsfolk';
import { UserError } from '../../lib/errors';
import { embed } from '../../lib/embeds';
import { bar, num } from '../../lib/format';
import { icon } from '../../lib/icons';
import { chainOf, claimStep, meet, skillLevelText, titleName, type ChainView, type Claimed } from '../../services/townsfolk';
import { rewardText } from '../starter';
import { back, btn, fit, ids, MAIN, NAV, select, row, rows, type Payload, type ScreenCtx } from '../kit';
import type { ScreenModule } from './types';

/**
 * The townsfolk (RPG Phase 1, content/townsfolk.ts): `adv` lists them, `adv.<npc>` is a conversation with
 * one of them. Always private (/adventure replies privately; the journal opens it in its own private
 * message), so dialogue never fills a channel.
 */
const dots = (step: number) => Array.from({ length: CHAIN_LENGTH }, (_, i) => (i + 1 < step || step >= CHAIN_DONE ? '●' : '○')).join('');

function statusLine(c: ChainView): string {
  if (c.step >= CHAIN_DONE) return '✓ All done';
  if (c.step === 0) return 'Not met yet';
  if (c.claimable) return '**Wants a word!**';
  return `Step ${c.step}/${CHAIN_LENGTH}: ${c.current!.task}${c.target > 1 ? ` (${c.progress}/${c.target})` : ''}`;
}

function rewardLine(n: Npc, s: ChainStep, step: number): string {
  if (n.id === 'oct') return step < CHAIN_LENGTH ? `Getting started pays ${rewardText(STARTER_STEPS[step - 1]!.reward)}` : `The title **${titleName(n.title)}**`;
  const parts = [
    s.skillXp ? `+${num(s.skillXp.xp)} ${skillInfo[s.skillXp.skill].name} XP` : null,
    s.xp ? `+${num(s.xp)} adventurer XP` : null,
    step === CHAIN_LENGTH ? `the title **${titleName(n.title)}**` : null,
    step === CHAIN_LENGTH && n.recipe ? `the **${getCosmetic(n.recipe)?.name}** recipe` : null,
  ].filter(Boolean);
  return parts.join(' · ');
}

function list(ctx: ScreenCtx): Payload {
  const p = ctx.profile;
  const e = embed('economy').setTitle("🏝️ Oct's Island: the townsfolk").setDescription([
    ctx.note,
    'Each of them has five errands. Finish one, then talk to them: they pay in XP, and the last errand teaches you something.',
    '',
    ...npcs.map((n) => {
      const c = chainOf(p, n.id);
      return `${n.emoji} **${n.name}** · ${n.role}  ${dots(c.step)}\n${statusLine(c)}`;
    }),
  ].filter((l) => l !== undefined && l !== null).join('\n'));
  return {
    embeds: [e],
    components: [
      select(ids.pick(ctx.owner, ctx.origin, 'adv'), 'Talk to…', npcs.map((n) => {
        const c = chainOf(p, n.id);
        return { label: `${n.name} (${n.role})`, value: n.id, emoji: n.emoji, description: fit(statusLine(c).replace(/\*/g, ''), 100) };
      })),
      row(back(ctx, null), btn(ids.go(ctx.owner, 'map'), 'Map', NAV)),
    ],
  };
}

function talk(ctx: ScreenCtx, id: NpcId): Payload {
  const n = getNpc(id)!;
  const c = chainOf(ctx.profile, id);
  const say = (line: string) => `> ${n.emoji} *“${line}”*`;
  const lines: (string | null | undefined)[] = [ctx.note, ctx.note ? '' : null, `-# ${n.blurb}`, `${dots(c.step)}  ${statusLine(c)}`, ''];
  const buttons = [back(ctx, 'adv')];
  if (c.step === 0) {
    lines.push(say(n.hello));
    buttons.push(btn(ids.act(ctx.owner, ctx.origin, `adv.${id}`, 'meet'), `Meet ${n.name}`, MAIN));
  } else if (c.step >= CHAIN_DONE) {
    lines.push(say(n.steps[CHAIN_LENGTH - 1]!.done), '', `${icon('success')} Errands done. Title: **${titleName(n.title)}**${n.recipe ? ` · recipe: **${getCosmetic(n.recipe)?.name}** (in /craft › Cosmetics)` : ''}`);
    if (n.shortcut) buttons.push(btn(ids.go(ctx.owner, n.shortcut.activity), n.shortcut.label, NAV));
  } else {
    const s = c.current!;
    lines.push(say(s.start), '', `**${c.claimable ? 'Done:' : 'To do:'}** ${s.task}`);
    if (c.target > 1) lines.push(`${bar(c.progress, c.target)} ${c.progress}/${c.target}`);
    lines.push(`-# Reward: ${rewardLine(n, s, c.step)}`);
    if (c.claimable) buttons.push(btn(ids.act(ctx.owner, ctx.origin, `adv.${id}`, 'claim'), `Talk to ${n.name}`, MAIN));
    const go = s.activity ?? (id === 'oct' && c.step === CHAIN_LENGTH ? 'map' : null);
    if (go && !c.claimable) buttons.push(btn(ids.go(ctx.owner, go === 'map' ? 'map' : go), fit(go === 'map' ? 'Open the map' : `Go: /${go}`), NAV));
    if (id === 'oct' && c.step < CHAIN_LENGTH && STARTER_STEPS[c.step - 1]?.command === 'shop') buttons.push(btn(ids.nav(ctx.owner, ctx.origin, 'shop'), 'Shop', NAV));
  }
  const e = embed('economy').setTitle(`${n.emoji} ${n.name}, the ${n.role.toLowerCase()}`).setDescription(lines.filter((l) => l !== null && l !== undefined).join('\n'));
  // Their portrait in the corner (assets/items/npc_<id>.card.png)
  return { embeds: [e], components: rows(...buttons), files: withItemArt(e, `npc_${id}`), attachments: [] };
}

/** What a claim says: their line, the rewards, then the next errand. */
function claimNote(r: Claimed): string {
  const n = getNpc(r.npc)!;
  const recipe = r.recipe ? getRecipe(r.recipe) : null;
  return [
    `> ${n.emoji} *“${r.done}”*`,
    `${icon('success')} **Errand ${r.step}/${CHAIN_LENGTH} done** ${[r.skillXp ? `+${num(r.skillXp.xp)} ${skillInfo[r.skillXp.skill].name} XP` : null, r.xp ? `+${num(r.xp)} adventurer XP` : null].filter(Boolean).join(' · ')}`,
    skillLevelText(r),
    ...r.areasOpened.map((a) => `${a} is in reach now (it may also need a better tool).`),
    r.levelUp ? `🎉 **Adventurer level ${r.levelUp.to}!**` : null,
    r.title ? `🏷️ New title: **${titleName(r.title)}** (wear it from the Wardrobe)` : null,
    recipe ? `📜 New recipe: **${getCosmetic(recipe.output)?.name}** (/craft › Cosmetics)` : null,
  ].filter(Boolean).join('\n');
}

/** adv · adv.<npc> */
export const adventureScreen: ScreenModule = {
  render(path, ctx) {
    const id = path[1] as NpcId | undefined;
    return id && getNpc(id) ? talk(ctx, id) : list(ctx);
  },
  async act(path, action, _args, interaction, ctx) {
    const id = path[1] as NpcId;
    if (!getNpc(id)) return { path: 'adv' };
    try {
      if (action === 'meet') {
        await meet(ctx.owner, id, interaction.guildId);
        return { path: `adv.${id}` };
      }
      if (action === 'claim') {
        const r = await claimStep(ctx.owner, id, interaction.guildId);
        return { path: `adv.${id}`, note: claimNote(r) };
      }
    } catch (err) {
      if (err instanceof UserError) return { path: `adv.${id}`, note: `${icon('error')} ${err.message}` };
      throw err;
    }
    return { path: `adv.${id}` };
  },
};
