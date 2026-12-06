import { AttachmentBuilder } from 'discord.js';
import { gardenRules, getCrop, landCrops, seedId, tideCrops, tideRules } from '../../content/garden';
import { gardenCard, type GardenBedCard, type GardenCardData } from '../../lib/cards';
import type { Plot } from '../../game/garden';
import { getItem, itemLabel } from '../../content/items';
import { UserError } from '../../lib/errors';
import { embed } from '../../lib/embeds';
import { coins, num, timeLeft } from '../../lib/format';
import { icon, titleIcon } from '../../lib/icons';
import { buyPlot, harvestAll, nextPlotPrice, plant, plotsOf, setGardenPing, waterAll } from '../../services/garden';
import { unlockLevel } from '../../services/progression';
import { wishHits } from '../../services/wishlist';
import { back, btn, ids, MAIN, NAV, row, select, type Payload, type ScreenCtx } from '../kit';
import type { ScreenModule } from './types';

/** /garden (content/garden.ts): the plots, Plant (a seed you own, or buy one), Water all, Harvest all, Buy plot. */
function view(ctx: ScreenCtx, tier?: number | 'tide'): Payload {
  const p = ctx.profile;
  if (unlockLevel(p) < gardenRules.level) {
    return { embeds: [embed('economy').setTitle(`${titleIcon('shop')} Garden`).setDescription(`${icon('locked')} The garden opens at adventurer level ${gardenRules.level}.`)], components: [row(back(ctx, null))] };
  }
  const now = Date.now();
  const plots = plotsOf(p, now);
  const tide = plotsOf(p, now, 'tide');
  const inv = (p.inventory ?? {}) as Record<string, number>;
  const price = nextPlotPrice(p);
  // The garden card (src/lib/cards.ts): the picture is the garden
  const png = gardenCard(cardData(p, plots, tide, price, now));
  const e = embed('economy').setTitle(`${titleIcon('shop')} Garden`).setDescription([
    ctx.note,
    '-# Plant below (your seeds first; otherwise one is bought). Water once: −20% time. Crops next to the right partner can cross into secret hybrids; 1 in 200 grows giant.',
  ].filter((l) => l).join('\n')).setImage('attachment://garden.png').setFooter({ text: `Wallet ${coins(p.wallet)}` });

  const ready = [...plots, ...tide].some((x) => x.state === 'ready' || x.state === 'wilted');
  const dry = plots.some((x) => x.state === 'growing' && !x.watered);
  const empty = plots.some((x) => x.state === 'empty');
  const tideEmpty = tide.some((x) => x.state === 'empty');
  const components = [];
  // Two steps (menus hold at most 10): pick a grow time, then one of its crops
  if ((empty || tideEmpty) && !tier) {
    components.push(select(ids.pick(ctx.owner, ctx.origin, 'garden.t'), 'Plant a seed: pick a grow time…', [
      ...(empty ? GROW_TIMES.map((h) => ({
        label: `${h} h crops`, value: String(h), emoji: landCrops().find((c) => c.growHours === h)!.emoji,
        description: landCrops().filter((c) => c.growHours === h).map((c) => c.name).join(', '),
      })) : []),
      ...(tideEmpty ? [{ label: 'Tide pool', value: 'tide', emoji: '🌊', description: tideCrops().map((c) => c.name).join(', ') }] : []),
    ]));
  }
  if (tier) {
    const list = tier === 'tide' ? tideCrops() : landCrops().filter((c) => c.growHours === tier);
    components.push(select(ids.act(ctx.owner, ctx.origin, 'garden', 'plant'), tier === 'tide' ? 'Plant in the tide pool…' : `Plant a ${tier} h crop…`, list.map((c) => {
      const own = inv[seedId(c)] ?? 0;
      return { label: `${c.name} · ${c.growHours} h`, value: c.id, emoji: c.emoji, description: own ? `You have ${num(own)} seed${own === 1 ? '' : 's'} · sells for ${coins(c.sellPrice).replace(/\*/g, '')}` : `Seed ${coins(c.seedPrice).replace(/\*/g, '')} · sells for ${coins(c.sellPrice).replace(/\*/g, '')}` };
    })));
  }
  components.push(row(
    back(ctx, null),
    btn(ids.act(ctx.owner, ctx.origin, 'garden', 'harvest'), 'Harvest all', MAIN, { disabled: !ready }),
    btn(ids.act(ctx.owner, ctx.origin, 'garden', 'water'), 'Water all', NAV, { disabled: !dry }),
    ...(price !== null ? [btn(ids.act(ctx.owner, ctx.origin, 'garden', 'plot'), `Buy bed · ${coins(price).replace(/\*/g, '')}`, NAV, { disabled: p.wallet < price })] : []),
    ...pingButton(ctx, [...plots, ...tide]),
  ));
  return { embeds: [e], components, files: [new AttachmentBuilder(png, { name: 'garden.png' })] };
}

const GROW_TIMES = [...new Set(landCrops().map((c) => c.growHours))];

/** garden · garden.t.<hours> (choosing a crop of that grow time) */
export const gardenScreen: ScreenModule = {
  render(path, ctx) {
    if (path[1] === 't' && path[2] === 'tide') return view(ctx, 'tide');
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
          const c = getCrop(id)!;
          return { path: 'garden', note: `${icon('success')} Planted **${c.name}** in ${r.area === 'tide' ? 'the tide pool' : `bed ${r.plot + 1}`}${r.bought ? ` (seed ${coins(c.seedPrice)})` : ''}. Ready in ${c.growHours} h.` };
        }
        case 'water': {
          const n = await waterAll(ctx.owner, interaction.guildId);
          return { path: 'garden', note: `${icon('success')} Watered ${n} bed${n === 1 ? '' : 's'}: 20% less time to wait.` };
        }
        case 'harvest': {
          const h = await harvestAll(ctx.owner, interaction.guildId);
          const got = Object.entries(h.items).map(([id, q]) => itemLabel(id, q)).join(', ');
          return { path: 'garden', note: [
            `${icon('success')} Harvested ${h.plots} bed${h.plots === 1 ? '' : 's'}: ${got}${h.coins ? ` · **+${coins(h.coins)}**` : ''}`,
            ...h.hybrids.map((id) => `🧬 **A hybrid!** Your crops crossed into a **${itemLabel(id)}**. It's in your book now.`),
            ...wishHits(ctx.profile, Object.keys(h.items)).map((id) => `⭐ **On your wishlist!** ${itemLabel(id)}`),
            ...h.giants.map((g) => `🏆 **A giant ${getItem(g.crop)?.name}: ${g.kg.toLocaleString('en-US')} kg!** It paid double${g.best ? ', and it\'s your biggest yet (/leaderboard board:Biggest giant)' : ''}.`),
            h.shinies.length ? `✨ **Shiny!** ${h.shinies.map((id) => getItem(id)?.name).join(', ')}` : null,
            h.bugs.length ? `🐞 A bug was hiding in the leaves: ${h.bugs.map((id) => itemLabel(id)).join(', ')}` : null,
          ].filter(Boolean).join('\n') };
        }
        case 'plot': {
          const n = await buyPlot(ctx.owner, interaction.guildId);
          return { path: 'garden', note: `${icon('success')} Bed ${n} is yours.` };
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
function pingButton(ctx: ScreenCtx, plots: Plot[]) {
  if (ctx.profile.settings?.noPings) return [];
  const growing = plots.filter((x) => x.state === 'growing');
  if (growing.some((x) => !x.ping)) return [btn(ids.act(ctx.owner, ctx.origin, 'garden', 'ping'), 'Ping me when ready', NAV, { emoji: '🔔' })];
  if (growing.length) return [btn(ids.act(ctx.owner, ctx.origin, 'garden', 'unping'), 'Cancel ping', NAV, { emoji: '🔕' })];
  return [];
}

/** What the garden card shows (src/lib/cards.ts gardenCard). */
function cardData(p: ScreenCtx['profile'], plots: Plot[], tide: Plot[], price: number | null, now: number): GardenCardData {
  const bedOf = (x: Plot): GardenBedCard => {
    if (x.state === 'empty' || !x.crop) return { state: 'empty', name: 'Empty', sub: 'Pick a seed' };
    const c = x.crop;
    if (x.state === 'wilted') return { state: 'wilted', crop: c.id, name: c.name, sub: 'Wilted · half value', ping: x.ping };
    if (x.state === 'ready') {
      return x.giantKg
        ? { state: 'giant', crop: c.id, name: c.name, sub: 'Ready', giant: `GIANT · ${x.giantKg.toLocaleString('en-US')} kg` }
        : { state: 'ready', crop: c.id, name: c.name, sub: 'Ready' };
    }
    const start = x.plantedAt?.getTime() ?? now;
    const progress = Math.min(1, Math.max(0, (now - start) / Math.max(1, x.readyAt!.getTime() - start)));
    return { state: progress < 0.25 ? 'seed' : progress < 0.6 ? 'sprout' : 'leafy', crop: c.id, name: c.name, sub: timeLeft(x.readyAt!.getTime() - now), progress, watered: x.watered, ping: x.ping };
  };
  const land = plots.map(bedOf);
  // Beds you don't have yet: the next one with its price, the rest just locked
  // Only the next bed to unlock (with its price); the rest are one "+N more beds later" line
  const remaining = gardenRules.startPlots + gardenRules.plotPrices.length - land.length;
  if (remaining > 0 && price !== null) land.push({ state: 'locked', name: 'Next bed', sub: `₪${price.toLocaleString('en-US')}` });
  const readyN = [...plots, ...tide].filter((x) => x.state === 'ready').length;
  const next = [...plots, ...tide].filter((x) => x.state === 'growing').map((x) => x.readyAt!.getTime() - now).sort((a, b) => a - b)[0];
  const status = [readyN ? `${readyN} ready` : null, next !== undefined ? `next in ${timeLeft(next)}` : null].filter(Boolean).join(' · ') || 'Nothing growing';
  return {
    title: 'Your garden',
    status,
    land,
    tide: tide.length ? tide.map(bedOf) : null,
    tideLocked: `Unlocks at Fishing ${tideRules.fishingLevel}`,
    moreLater: Math.max(0, remaining - 1),
  };
}
