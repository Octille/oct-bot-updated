import { infoCard } from '../../ui/infoCard';
import { SlashCommandBuilder } from 'discord.js';
import { defineCommand } from '../../framework/types';
import { titleIcon } from '../../lib/icons';
import { relative } from '../../lib/format';

export default defineCommand({
  data: new SlashCommandBuilder().setName('userinfo').setDescription('Account and server details for a member')
    .addUserOption((o) => o.setName('user').setDescription('Who (default: you)')),
  category: 'utility',
  async execute({ interaction }) {
    const user = await (interaction.options.getUser('user') ?? interaction.user).fetch().catch(() => interaction.options.getUser('user') ?? interaction.user);
    const member = interaction.inCachedGuild() ? interaction.options.getMember('user') ?? (user.id === interaction.user.id ? interaction.member : null) : null;
    const roles = member ? [...member.roles.cache.values()].filter((r) => r.id !== interaction.guildId).sort((a, b) => b.position - a.position) : [];
    const shown = roles.slice(0, 15).map((r) => `${r}`).join(' ');
    const lines = [`🎂 Account created ${relative(user.createdAt)}`];
    if (member) {
      lines.push(`📥 Joined this server ${member.joinedAt ? relative(member.joinedAt) : 'at an unknown time'}`);
      if (member.premiumSince) lines.push(`💎 Boosting since ${relative(member.premiumSince)}`);
    }
    return interaction.reply(infoCard({
      heading: `-# ${titleIcon('info')} Member\n### ${user.displayName}\n${user.tag}${user.bot ? ' · bot' : ''}${member?.nickname ? ` · nickname **${member.nickname}**` : ''}`,
      picture: user.displayAvatarURL({ size: 256 }),
      lines,
      extra: member ? `**Roles (${roles.length})**\n${(shown + (roles.length > 15 ? ` and ${roles.length - 15} more` : '')) || 'None'}` : null,
      banner: user.bannerURL({ size: 1024 }),
      footer: `ID ${user.id}`,
    }));
  },
});
