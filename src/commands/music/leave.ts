import { PermissionFlagsBits, SlashCommandBuilder, type GuildMember } from 'discord.js';
import { defineCommand } from '../../framework/types';
import { embed } from '../../lib/embeds';
import { UserError } from '../../lib/errors';
import { icon, titleIcon } from '../../lib/icons';
import { stop } from '../../music/actions';
import { lavalink, leaveBlocker, listenersFor } from '../../music/manager';

export default defineCommand({
  data: new SlashCommandBuilder().setName('leave').setDescription('Stop the music, clear the queue and leave the voice channel'),
  category: 'music',
  guildOnly: true,
  async execute({ interaction, client }) {
    const player = lavalink()?.getPlayer(interaction.guildId!);
    if (!player) throw new UserError("I'm not in a voice channel.");
    const member = interaction.member as GuildMember;
    const blocked = leaveBlocker({
      userId: interaction.user.id,
      startedBy: player.getData<string>('startedBy'),
      manageChannels: member.permissions.has(PermissionFlagsBits.ManageChannels),
      inBotChannel: !!player.voiceChannelId && member.voice.channelId === player.voiceChannelId,
      listeners: listenersFor(client, player) ?? 0,
    });
    if (blocked) throw new UserError(blocked);
    await stop(player);
    return interaction.reply({ embeds: [embed('music').setTitle(`${titleIcon('music')} Leave`).setDescription(`${icon('success')} Stopped, cleared the queue and left the voice channel.`)] });
  },
});
