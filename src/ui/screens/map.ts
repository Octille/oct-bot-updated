import { AttachmentBuilder, type ButtonInteraction } from 'discord.js';
import { areas, skillInfo, type SkillId } from '../../content/skills';
import { areaLock, currentArea, skillLevel, skillXpOf } from '../../game/skills';
import { levelFromXp } from '../../content/levels';
import { getNpc } from '../../content/townsfolk';
import { pixelIslandMap, type MapData } from '../../lib/pixelMap';
import { embed } from '../../lib/embeds';
import { UserError } from '../../lib/errors';
import { icon, titleIcon } from '../../lib/icons';
import { launchCommand } from '../../framework/launch';
import { noteUse } from '../../services/commandStats';
import { getProfile } from '../../services/economy';
import { resolveArea } from '../../services/skills';
import { back, btn, fit, ids, NAV, row, select, SUGGESTED, type Payload, type ScreenCtx } from '../kit';
import { makeId } from '../../lib/customId';
import { timeLeft } from '../../lib/format';
import type { ScreenModule } from './types';

/**
 * /map (RPG Phase 1): Oct's Island as a pixel-art card (src/lib/pixelMap.ts) right under the title, then one
 * line per region (open areas in bold, the next unlock under it) and a "Go to…" menu per region that starts
 * the activity in the area you picked. Two embeds, because Discord puts an embed's image below its text.
 */
export const REGIONS: { skill: SkillId; name: string }[] = [
  { skill: 'fish', name: 'Coast' },
  { skill: 'mine', name: 'Caves' },
  { skill: 'hunt', name: 'Wilds' },
  { skill: 'dig', name: 'Ruins' },
];

/** The last activity you did (latest cooldown) and the area it's set to: the red pin. */
/** When the adventure cooldown ends (from the profile's cooldowns), or null. */
function adventureCooldown(p: ScreenCtx['profile']): Date | null {
  const cds = p.cooldowns as unknown as Map<string, Date> | Record<string, Date> | undefined;
  const v = cds instanceof Map ? cds.get('adventure') : cds?.adventure;
  return v ? new Date(v) : null;
}

export function lastVisit(p: ScreenCtx['profile']): MapData['here'] {
  const cds = p.cooldowns as unknown as Map<string, Date> | Record<string, Date> | undefined;
  const at = (k: string) => {
    const v = cds instanceof Map ? cds.get(k) : cds?.[k];
    return v ? new Date(v).getTime() : 0;
  };
  const best = REGIONS.map((r) => ({ r: r.skill, t: at(r.skill) })).sort((x, y) => y.t - x.t)[0]!;
  return best.t ? { region: best.r, tier: currentArea(p, best.r) } : undefined;
}

export function mapData(ctx: ScreenCtx): MapData {
  const p = ctx.profile;
  const regions = {} as MapData['regions'];
  for (const r of REGIONS) {
    const level = skillLevel(skillXpOf(p, r.skill));
    regions[r.skill] = areas[r.skill].map((a) => {
      const lock = areaLock(p, r.skill, a.tier);
      return { tier: a.tier, locked: lock ? (level < a.level ? String(a.level) : '') : null };
    });
  }
  return { town: ctx.town ?? 'your town', adventurerLevel: levelFromXp(p.account?.xp ?? 0).level, regions, here: lastVisit(p) };
}

function view(ctx: ScreenCtx): Payload {
  const p = ctx.profile;
  const data = mapData(ctx);
  const card = embed('economy').setTitle(`${titleIcon('map')} Map`).setImage('attachment://map.png');
  if (ctx.note) card.setDescription(ctx.note);
  const lines: string[] = [];
  const components = [];
  for (const r of REGIONS) {
    const level = skillLevel(skillXpOf(p, r.skill));
    const open = areas[r.skill].filter((a) => !areaLock(p, r.skill, a.tier));
    const here = data.here?.region === r.skill ? data.here.tier : 0;
    lines.push(`${icon(`region_${r.skill}`)} **${r.name}** · ${skillInfo[r.skill].name} ${level}: ${open.map((a) => `**${a.name}**${a.tier === here ? ` ${icon('here')}` : ''}`).join(' · ') || 'nothing open yet'}`);
    const next = areas[r.skill].find((a) => areaLock(p, r.skill, a.tier));
    if (next) {
      const lock = areaLock(p, r.skill, next.tier)!;
      // "at Fishing 30", "with a Steel Shovel", or both in brackets: "(Mining 30 and a Gold Pickaxe)"
      const both = lock.split(' + ');
      lines.push(`-# Next: ${next.name} ${both.length > 1 ? `(${both.join(' and ')})` : `${lock.startsWith('a ') ? 'with' : 'at'} ${lock}`}`);
    }
    if (open.length) {
      components.push(select(ids.act(ctx.owner, ctx.origin, 'map', 'go', r.skill), `Go: ${r.name} (${skillInfo[r.skill].name})…`, open.map((a) => ({
        label: a.name, value: `${r.skill}.${a.tier}`, emoji: a.emoji, description: a.blurb,
      }))));
    }
  }
  // Adventure (docs/ADVENTURES.md): blue when ready, grey with the time left on cooldown
  const advUntil = adventureCooldown(p);
  const advLeft = advUntil ? advUntil.getTime() - Date.now() : 0;
  components.push(row(
    back(ctx, null),
    advLeft > 0 ? btn(makeId('av', ctx.owner, 'pick'), fit(`Adventure · ${timeLeft(advLeft)}`), NAV) : btn(makeId('av', ctx.owner, 'pick'), 'Adventure', SUGGESTED),
    btn(ids.nav(ctx.owner, ctx.origin, 'adv'), 'Townsfolk', NAV, { emoji: getNpc('oct')!.emoji }),
  ));
  const list = embed('economy').setDescription(lines.join('\n'));
  return { embeds: [card, list], components, files: [new AttachmentBuilder(pixelIslandMap(data), { name: 'map.png' })], attachments: [] };
}

/** map */
export const mapScreen: ScreenModule = {
  render(_path, ctx) {
    return view(ctx);
  },
  async act(_path, action, _args, interaction, ctx) {
    if (action !== 'go' || !interaction.isStringSelectMenu()) return { path: 'map' };
    const [skill, tier] = (interaction.values[0] ?? '').split('.') as [SkillId, string];
    if (!REGIONS.some((r) => r.skill === skill)) return { path: 'map' };
    try {
      // Remembers the area (as `area:` would), then starts the activity there as a new message
      await resolveArea(ctx.owner, await getProfile(ctx.owner), skill, tier);
    } catch (err) {
      if (err instanceof UserError) return { path: 'map', note: `${icon('error')} ${err.message}` };
      throw err;
    }
    noteUse(`map.go.${skill}_${tier}`, { userId: ctx.owner, guildId: interaction.guildId });
    await launchCommand(skill, interaction as unknown as ButtonInteraction);
    return { handled: true };
  },
};
