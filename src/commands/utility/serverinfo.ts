import { infoCard } from '../../ui/infoCard';
import { ChannelType, SlashCommandBuilder } from 'discord.js';
import { defineCommand } from '../../framework/types';
import { titleIcon } from '../../lib/icons';
import { num, relative } from '../../lib/format';

export default defineCommand({
  data: new SlashCommandBuilder().setName('serverinfo').setDescription('Details about this server'),
  category: 'utility',
  guildOnly: true,
  async execute({ interaction }) {
    const guild = interaction.guild!;
    const channels = guild.channels.cache;
    const count = (...types: ChannelType[]) => channels.filter((c) => types.includes(c.type)).size;
    const text = count(ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildForum);
    const voice = count(ChannelType.GuildVoice, ChannelType.GuildStageVoice);
    const boosts = guild.premiumSubscriptionCount ?? 0;
    return interaction.reply(infoCard({
      heading: `-# ${titleIcon('info')} Server\n### ${guild.name}${guild.description ? `\n${guild.description}` : ''}`,
      picture: guild.iconURL({ size: 256 }),
      lines: [
        `👥 **${num(guild.memberCount)}** members · owned by <@${guild.ownerId}>`,
        `💬 **${num(text)}** text · 🔊 **${num(voice)}** voice channels`,
        `🎭 **${num(guild.roles.cache.size - 1)}** roles · 😀 **${num(guild.emojis.cache.size)}** emojis`,
        boosts ? `💎 **${num(boosts)}** boost${boosts === 1 ? '' : 's'} (level ${guild.premiumTier})` : '💎 No boosts yet',
        `🎂 Created ${relative(guild.createdAt)}`,
      ],
      banner: guild.bannerURL({ size: 1024 }),
      footer: `ID ${guild.id}`,
    }));
  },
});
