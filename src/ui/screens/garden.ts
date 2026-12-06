import { crops, gardenRules, seedId } from '../../content/garden';
import { getItem, itemLabel } from '../../content/items';
import { UserError } from '../../lib/errors';
import { embed } from '../../lib/embeds';
import { coins, num, timeLeft } from '../../lib/format';
import { icon, titleIcon } from '../../lib/icons';
import { buyPlot, harvestAll, nextPlotPrice, plant, plotsOf, setGardenPing, waterAll } from '../../services/garden';
import { unlockLevel } from '../../services/progression';
import { back, btn, ids, MAIN, NAV, row, select, type Payload, type ScreenCtx } from '../kit';
import type { ScreenModule } from './types';

/** /garden (content/garden.ts): the plots, Plant (a seed you own, or buy one), Water all, Harvest all, Buy plot. */
function view(ctx: ScreenCtx, tier?: number): Payload {
  const p = ctx.profile;
  if (unlockLevel(p) < gardenRules.level) {
    return { embeds: [embed('economy').setTitle(`${titleIcon('shop')} Garden`).setDescription(`${icon('locked')} The garden opens at account level ${gardenRules.level}.`)], components: [row(back(ctx, null))] };
  }
  const now = Date.now();
  const plots = plotsOf(p, now);
  const inv = (p.inventory ?? {}) as Record<string, number>;
  const lines = plots.map((x) => {
    const n = `**${x.index + 1}.**`;
    if (x.state === 'empty') return `${n} empty`;
    const name = `${x.crop!.emoji} ${x.crop!.name}`;
    if (x.state === 'growing') return `${n} ${name} · ready in ${timeLeft(x.readyAt!.getTime() - now)}${x.watered ? ' · watered' : ''}`;
    if (x.state === 'ready') return `${n} ${name} · **ready!** (wilts in ${timeLeft(x.wiltAt!.getTime() - now)})`;
    return `${n} ${name} · ${icon('warning')} wilted: harvest it for half its value`;
  });
  const price = nextPlotPrice(p);
  if (price !== null) lines.push(`${icon('locked')} Plot ${plots.length + 1}: ${coins(price)}`);
  const e = embed('economy').setTitle(`${titleIcon('shop')} Garden`).setDescription([
    ctx.note, ctx.note ? '' : null,
    ...lines,
    '',
    '-# Pick a seed below to plant it in the first empty plot (seeds you own first; otherwise it\'s bought). Water once to cut the time left by 20%. Ready crops wait 2× their grow time, then wilt to half value.',
  ].filter((l) => l !== null).join('\n')).setFooter({ text: `Wallet ${coins(p.wallet)}` });

  const ready = plots.some((x) => x.state === 'ready' || x.state === 'wilted');
  const dry = plots.some((x) => x.state === 'growing' && !x.watered);
  const empty = plots.some((x) => x.state === 'empty');
  const components = [];
  // Two steps (menus hold at most 10): pick a grow time, then one of its crops
  if (empty && !tier) {
    components.push(select(ids.pick(ctx.owner, ctx.origin, 'garden.t'), 'Plant a seed: pick a grow time…', GROW_TIMES.map((h) => ({
      label: `${h} h crops`, value: String(h), emoji: crops.find((c) => c.growHours === h)!.emoji,
      description: crops.filter((c) => c.growHours === h).map((c) => c.name).join(', '),
    }))));
  }
  if (empty && tier) {
    components.push(select(ids.act(ctx.owner, ctx.origin, 'garden', 'plant'), `Plant a ${tier} h crop…`, crops.filter((c) => c.growHours === tier).map((c) => {
      const own = inv[seedId(c)] ?? 0;
      return { label: `${c.name} · ${c.growHours} h`, value: c.id, emoji: c.emoji, description: own ? `You have ${num(own)} seed${own === 1 ? '' : 's'} · sells for ${coins(c.sellPrice).replace(/\*/g, '')}` : `Seed ${coins(c.seedPrice).replace(/\*/g, '')} · sells for ${coins(c.sellPrice).replace(/\*/g, '')}` };
    })));
  }
  components.push(row(
    back(ctx, null),
    btn(ids.act(ctx.owner, ctx.origin, 'garden', 'harvest'), 'Harvest all', MAIN, { disabled: !ready }),
    btn(ids.act(ctx.owner, ctx.origin, 'garden', 'water'), 'Water all', NAV, { disabled: !dry }),
    ...(price !== null ? [btn(ids.act(ctx.owner, ctx.origin, 'garden', 'plot'), `Buy plot · ${coins(price).replace(/\*/g, '')}`, NAV, { disabled: p.wallet < price })] : []),
    ...pingButton(ctx, plots),
  ));
  return { embeds: [e], components };
}

const GROW_TIMES = [...new Set(crops.map((c) => c.growHours))];

/** garden · garden.t.<hours> (choosing a crop of that grow time) */
export const gardenScreen: ScreenModule = {
  render(path, ctx) {
    const h = path[1] === 't' ? Number(path[2]) : undefined;
    return view(ctx, h && GROW_TIMES.includes(h) ? h : undefined);
  },
  async act(_path, action, _args, interaction, ctx) {
    try {
      switch (action) {
        case 'plant': {
          if (!interaction.isStringSelectMenu()) return { path: 'garden' };
          const id = interaction.values[0]!;
          const r = await plant(ctx.owner, id, undefined, interaction.guildId);
          const c = crops.find((x) => x.id === id)!;
          return { path: 'garden', note: `${icon('success')} Planted ${c.emoji} **${c.name}** in plot ${r.plot + 1}${r.bought ? ` (seed ${coins(c.seedPrice)})` : ''}. Ready in ${c.growHours} h.` };
        }
        case 'water': {
          const n = await waterAll(ctx.owner, interaction.guildId);
          return { path: 'garden', note: `${icon('success')} Watered ${n} plot${n === 1 ? '' : 's'}: 20% less time to wait.` };
        }
        case 'harvest': {
          const h = await harvestAll(ctx.owner, interaction.guildId);
          const got = Object.entries(h.items).map(([id, q]) => itemLabel(id, q)).join(', ');
          return { path: 'garden', note: [
            `${icon('success')} Harvested ${h.plots} plot${h.plots === 1 ? '' : 's'}: ${got}${h.coins ? ` · **+${coins(h.coins)}** for wilted crops` : ''}`,
            h.shinies.length ? `✨ **Shiny!** ${h.shinies.map((id) => getItem(id)?.name).join(', ')}` : null,
            h.bugs.length ? `🐞 A bug was hiding in the leaves: ${h.bugs.map((id) => itemLabel(id)).join(', ')}` : null,
          ].filter(Boolean).join('\n') };
        }
        case 'plot': {
          const n = await buyPlot(ctx.owner, interaction.guildId);
          return { path: 'garden', note: `${icon('success')} Plot ${n} is yours.` };
        }
        case 'ping':
        case 'unping': {
          const n = await setGardenPing(ctx.owner, action === 'ping', interaction.guildId);
          return { path: 'garden', note: action === 'ping' ? `${icon('success')} I'll DM you when ${n === 1 ? 'it\'s' : 'they\'re'} ready (at most 3 DMs a day).` : 'Ping cancelled.' };
        }
      }
    } catch (err) {
      if (err instanceof UserError) return { path: 'garden', note: `${icon('error')} ${err.message}` };
      throw err;
    }
    return { path: 'garden' };
  },
};

/** 🔔 Ping me when ready / Cancel ping (hidden for players who chose "Don't offer pings"). */
function pingButton(ctx: ScreenCtx, plots: ReturnType<typeof plotsOf>) {
  if (ctx.profile.settings?.noPings) return [];
  const slots = (ctx.profile.garden?.slots ?? []) as unknown as ({ ping?: boolean } | null)[];
  const growing = plots.filter((x) => x.state === 'growing');
  const unpinged = growing.filter((x) => !slots[x.index]?.ping);
  if (unpinged.length) return [btn(ids.act(ctx.owner, ctx.origin, 'garden', 'ping'), 'Ping me when ready', NAV, { emoji: '🔔' })];
  if (growing.length) return [btn(ids.act(ctx.owner, ctx.origin, 'garden', 'unping'), 'Cancel ping', NAV, { emoji: '🔕' })];
  return [];
}
