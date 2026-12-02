import { ButtonBuilder, ButtonStyle, ContainerBuilder, MessageFlags, PermissionFlagsBits, SlashCommandBuilder, TextDisplayBuilder, type InteractionReplyOptions } from 'discord.js';
import { env } from '../../config/env';
import { BRAND } from '../../content/icons';
import { defineCommand } from '../../framework/types';
import { titleIcon } from '../../lib/icons';
import { row } from '../../ui/kit';

/**
 * The /dashboard reply (only you): a link to the web dashboard. In a server it opens that server:
 * its settings for members with Manage Server, its Music page for everyone else. The link carries
 * nothing but the server ID.
 */
export function dashboardReply(server: { id: string; name: string; canManage: boolean } | null): InteractionReplyOptions {
  const site = env.SITE_URL.replace(/\/$/, '');
  const [url, line, iconKey] = !server
    ? [`${site}/dashboard`, 'Pick a server to change its settings or control its music from your browser.', 'settings'] as const
    : server.canManage
      ? [`${site}/dashboard/${server.id}`, `Change OctBot's settings and control music for **${server.name}**.`, 'settings'] as const
      : [`${site}/dashboard/${server.id}#music`, `Control the music for **${server.name}** from your browser. Settings need **Manage Server**.`, 'music'] as const;
  const container = new ContainerBuilder().setAccentColor(BRAND)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(`### ${titleIcon(iconKey)} Dashboard\n${line}`))
    .addActionRowComponents(row(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Open dashboard').setURL(url)));
  return { components: [container], flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral, allowedMentions: { parse: [] } };
}

export default defineCommand({
  data: new SlashCommandBuilder().setName('dashboard').setDescription("OctBot's web dashboard: settings and music from your browser"),
  category: 'utility',
  async execute({ interaction }) {
    const guild = interaction.inGuild() ? interaction.guild : null;
    const server = interaction.guildId
      ? { id: interaction.guildId, name: guild?.name ?? 'this server', canManage: !!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild) }
      : null;
    await interaction.reply(dashboardReply(server));
  },
});
