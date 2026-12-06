import type { ButtonInteraction } from 'discord.js';
import { areas, skillInfo, type SkillId } from '../../content/skills';
import { areaLock, skillLevel, skillXpOf } from '../../game/skills';
import { embed } from '../../lib/embeds';
import { UserError } from '../../lib/errors';
import { icon } from '../../lib/icons';
import { launchCommand } from '../../framework/launch';
import { noteUse } from '../../services/commandStats';
import { getProfile } from '../../services/economy';
import { resolveArea } from '../../services/skills';
import { back, btn, ids, NAV, row, select, type Payload, type ScreenCtx } from '../kit';
import type { ScreenModule } from './types';

/**
 * /map (RPG Phase 1): Oct's Island as text for now (the illustrated map comes with the pixel art): the
 * four regions and their 20 areas, locked ones with what they need, and a "Go to…" menu per region that
 * starts the activity in the area you picked.
 */
export const REGIONS: { skill: SkillId; name: string; emoji: string }[] = [
  { skill: 'fish', name: 'The Coast', emoji: '🌊' },
  { skill: 'mine', name: 'The Caves', emoji: '⛰️' },
  { skill: 'hunt', name: 'The Wilds', emoji: '🌲' },
  { skill: 'dig', name: 'The Ruins', emoji: '🏛️' },
];

function view(ctx: ScreenCtx): Payload {
  const p = ctx.profile;
  const e = embed('economy').setTitle("🗺️ Oct's Island").setDescription([
    ctx.note,
    'The fog lifts as your skills grow. Pick an area below to go straight there.',
  ].filter(Boolean).join('\n'));
  const components = [];
  for (const r of REGIONS) {
    const here = Math.min(5, Math.max(1, (p.areas as Record<string, number> | undefined)?.[r.skill] ?? 1));
    const level = skillLevel(skillXpOf(p, r.skill));
    e.addFields({
      name: `${r.emoji} ${r.name} · ${skillInfo[r.skill].name} ${level}`,
      value: areas[r.skill].map((a) => {
        const lock = areaLock(p, r.skill, a.tier);
        return lock ? `🌫️ ~~${a.name}~~ · needs ${lock}` : `${a.emoji} **${a.name}**${a.tier === here ? ' · *you go here*' : ''}`;
      }).join('\n'),
      inline: true,
    });
    const open = areas[r.skill].filter((a) => !areaLock(p, r.skill, a.tier));
    if (open.length) {
      components.push(select(ids.act(ctx.owner, ctx.origin, 'map', 'go', r.skill), `Go: ${r.name.replace('The ', '')} (${skillInfo[r.skill].name})…`, open.map((a) => ({
        label: a.name, value: `${r.skill}.${a.tier}`, emoji: a.emoji, description: a.blurb,
      }))));
    }
  }
  components.push(row(back(ctx, null), btn(ids.nav(ctx.owner, ctx.origin, 'adv'), 'Townsfolk', NAV)));
  return { embeds: [e], components };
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
