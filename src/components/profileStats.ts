import { MessageFlags } from 'discord.js';
import { SKILLS, skillInfo } from '../content/skills';
import { defineComponent } from '../framework/types';
import { levelProgress } from '../game/skills';
import { embed } from '../lib/embeds';
import { num } from '../lib/format';
import { titleIcon } from '../lib/icons';
import { getProfile } from '../services/economy';

/** /profile's Stats button (`pstat:*:<user>`): lifetime numbers and skill levels, shown privately to whoever pressed it. */
export const profileStatsHandler = defineComponent({
  prefix: 'pstat',
  async execute({ interaction, id }) {
    if (!interaction.isButton()) return;
    const userId = id.args[0];
    if (!userId) return;
    const p = await getProfile(userId);
    const s = (p.stats ?? {}) as Record<string, number | undefined>;
    const name = userId === interaction.user.id ? 'Your' : `${(await interaction.client.users.fetch(userId).catch(() => null))?.displayName ?? 'Someone'}'s`;
    const skills = SKILLS.map((k) => {
      const { level, into, needed } = levelProgress(p.skills?.[k] ?? 0);
      return `${skillInfo[k].emoji} **${skillInfo[k].name} ${level}**${needed ? ` · ${num(into)}/${num(needed)} XP` : ' (max)'}`;
    });
    const lines = [
      ...skills,
      '',
      `Shifts worked **${num(s.worked ?? 0)}** · perfect **${num(s.perfectShifts ?? 0)}**`,
      `Fish caught **${num(s.fishCaught ?? 0)}** · mined **${num(s.mined ?? 0)}** · gems **${num(s.gemsFound ?? 0)}**`,
      `Hunts **${num(s.hunted ?? 0)}** · digs **${num(s.digs ?? 0)}** · treasures **${num(s.treasures ?? 0)}**`,
      `Searches **${num(s.searched ?? 0)}** · crimes **${num(s.crimes ?? 0)}** · begs **${num(s.begged ?? 0)}**`,
    ];
    await interaction.reply({ embeds: [embed('utility').setTitle(`${titleIcon('achievements')} ${name} stats`).setDescription(lines.join('\n'))], flags: MessageFlags.Ephemeral });
  },
});
