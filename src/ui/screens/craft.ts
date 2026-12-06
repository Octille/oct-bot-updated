import { findTool } from '../../content/tools';
import { chainDone } from '../../services/townsfolk';
import { recipes, getRecipe, type Recipe, type RecipeKind } from '../../content/crafting';
import { nextTool, type ToolSlot } from '../../content/tools';
import { getItem } from '../../content/items';
import { embed } from '../../lib/embeds';
import { coins, num } from '../../lib/format';
import { icon, titleIcon } from '../../lib/icons';
import { craft, craftBlock, needsOf, outputName } from '../../services/crafting';
import { back, btn, ids, MAIN, NAV, row, rows, select, type Payload, type ScreenCtx } from '../kit';
import type { ScreenModule } from './types';

/**
 * /craft (content/crafting.ts): `craft.<tab>` lists recipes (tools shows each tool's next tier),
 * `craft.r.<recipe>.<tab>` shows one with what you have and what's missing, and crafts it.
 */
const TABS: { id: string; kind: RecipeKind; label: string }[] = [
  { id: 'tools', kind: 'tool', label: 'Tools' },
  { id: 'items', kind: 'consumable', label: 'Consumables' },
  { id: 'looks', kind: 'cosmetic', label: 'Cosmetics' },
];
const SLOTS: ToolSlot[] = ['pickaxe', 'rod', 'weapon', 'shovel'];

function tabRecipes(ctx: ScreenCtx, kind: RecipeKind): Recipe[] {
  // Recipes the townsfolk teach stay hidden until you've learned them
  if (kind !== 'tool') return recipes.filter((r) => r.kind === kind && (!r.learnedFrom || chainDone(ctx.profile, r.learnedFrom)));
  // Tools: each slot's next tier (that's the only one you can craft)
  return SLOTS.map((slot) => nextTool(slot, ctx.profile.tools?.[slot]?.id ?? null)).flatMap((t) => (t ? recipes.filter((r) => r.id === t.id) : []));
}

function ready(ctx: ScreenCtx, r: Recipe): boolean {
  return !craftBlock(ctx.profile, r) && ctx.profile.wallet >= r.coins && needsOf(ctx.profile, r).every((n) => n.have >= n.need);
}

const tabRow = (ctx: ScreenCtx, current: string) => row(
  back(ctx, null),
  ...TABS.map((t) => btn(ids.nav(ctx.owner, ctx.origin, `craft.${t.id}`), t.label, t.id === current ? MAIN : NAV)),
);

/** The recipe's result as its pixel emoji (tools and items; cosmetics have none). */
function outputEmoji(r: Recipe): string {
  if (r.kind === 'tool') return findTool(r.slot!, r.output)?.emoji ?? '';
  if (r.kind === 'consumable') return getItem(r.output)?.emoji ?? '';
  return '';
}

function list(ctx: ScreenCtx, tabId: string): Payload {
  const tab = TABS.find((t) => t.id === tabId) ?? TABS[0]!;
  const list = tabRecipes(ctx, tab.kind);
  // Two lines per recipe; "count emoji name" uses non-breaking spaces so it never splits across lines
  const nb = (t: string) => t.replace(/ /g, '\u00A0');
  const lines = list.map((r) => {
    const missing = needsOf(ctx.profile, r).filter((n) => n.have < n.need);
    const block = craftBlock(ctx.profile, r);
    const second = block
      ? `-# ${block}`
      : missing.length
        ? `Missing: ${missing.map((n) => nb(`${num(n.need - n.have)} ${getItem(n.id)?.emoji ?? ''} ${n.name}`)).join(' · ')}`
        : ctx.profile.wallet < r.coins ? 'Not enough coins' : `${icon('success')} **Ready to craft**`;
    return `${outputEmoji(r)} **${outputName(r)}** · ${coins(r.coins)}\n${second}`;
  });
  const e = embed('economy').setTitle(`${titleIcon('craft')} Craft › ${tab.label}`).setDescription([
    ctx.note, ctx.note ? '' : null,
    tab.kind === 'tool' ? 'Crafting costs 80% of the shop price, plus materials. You can craft each tool\'s next tier.' : tab.kind === 'consumable' ? 'About 70% of the shop price, plus materials.' : 'Only made here.',
    '',
    ...(lines.length ? [lines.join('\n\n')] : ['Nothing to craft here: you have the best tools.']),
    '',
    '-# Materials drop from /fish, /mine, /hunt and /dig; higher areas drop finer grades. See them in /inventory → Crafting materials.',
  ].filter((l) => l !== null).join('\n')).setFooter({ text: `Wallet ${coins(ctx.profile.wallet)}` });
  const components = [tabRow(ctx, tab.id)];
  if (list.length) components.push(select(ids.pick(ctx.owner, ctx.origin, `craft.r`), 'Pick a recipe to see it', list.map((r) => ({ label: outputName(r), value: `${r.id}.${tab.id}`, description: `${coins(r.coins).replace(/\*/g, '')} + materials`, emoji: outputEmoji(r) || undefined }))));
  return { embeds: [e], components };
}

function recipeScreen(ctx: ScreenCtx, id: string, tabId: string): Payload {
  const r = getRecipe(id);
  if (!r) return list(ctx, tabId);
  const needs = needsOf(ctx.profile, r);
  const block = craftBlock(ctx.profile, r);
  const path = `craft.r.${id}.${tabId}`;
  const lines = [
    ctx.note, ctx.note ? '' : null,
    `${outputEmoji(r)} **${outputName(r)}**`,
    '',
    ...needs.map((n) => `${n.have >= n.need ? icon('success') : '✗'} ${getItem(n.id)?.emoji ?? ''} ${n.name} **${num(n.have)}/${num(n.need)}**`),
    `${ctx.profile.wallet >= r.coins ? icon('success') : '✗'} Coins **${coins(r.coins)}** (wallet ${coins(ctx.profile.wallet)})`,
    block ? `\n${icon('locked')} ${block}` : null,
  ].filter((l) => l !== null);
  const can = ready(ctx, r);
  const buttons = [back(ctx, `craft.${tabId}`), btn(ids.act(ctx.owner, ctx.origin, path, 'make', id, 1), can ? `Craft · ${coins(r.coins).replace(/\*/g, '')}` : 'Craft', MAIN, { disabled: !can })];
  if (r.kind === 'consumable') {
    const five = needsOf(ctx.profile, r, 5).every((n) => n.have >= n.need) && ctx.profile.wallet >= r.coins * 5;
    buttons.push(btn(ids.act(ctx.owner, ctx.origin, path, 'make', id, 5), 'Craft 5', NAV, { disabled: !five }));
  }
  return {
    embeds: [embed('economy').setTitle(`${titleIcon('craft')} Craft › ${outputName(r)}`).setDescription(lines.join('\n'))],
    components: rows(...buttons),
  };
}

export const craftScreen: ScreenModule = {
  render(path, ctx) {
    const [, a, b, c] = path;
    if (a === 'r' && b) return recipeScreen(ctx, b, c ?? 'tools');
    return list(ctx, a ?? 'tools');
  },
  async act(path, action, args, interaction, ctx) {
    if (action !== 'make') return { path: path.join('.') };
    const [id, qty] = args;
    const { recipe, qty: made } = await craft(ctx.owner, id!, Number(qty) || 1, interaction.guildId);
    return { path: path.join('.'), note: `${icon('success')} Crafted ${made > 1 ? `${made}× ` : ''}**${outputName(recipe)}**${recipe.kind === 'tool' ? ' and equipped it' : recipe.kind === 'cosmetic' ? ': equip it in /wardrobe' : ''}.` };
  },
};
