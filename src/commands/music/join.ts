import { PermissionFlagsBits, SlashCommandBuilder, type GuildMember } from 'discord.js';
import { defineCommand } from '../../framework/types';
import { embed } from '../../lib/embeds';
import { UserError } from '../../lib/errors';
import { icon, titleIcon } from '../../lib/icons';
import { musicRules } from '../../content/music';
import { lavalink, nodeReady, scheduleIdleLeave, startPlayer, voiceCheck } from '../../music/manager';
import { joinForTts } from '../../tts/connect';
import { messageContentAvailable, ttsSettings } from '../../tts/mode';
import { modeOf } from '../../tts/state';

/** Joins in TTS mode (docs/TTS.md); in music mode when the server turned TTS off. */
export default defineCommand({
  data: new SlashCommandBuilder().setName('join').setDescription('Join your voice channel and read chat aloud (TTS mode)'),
  category: 'music',
  guildOnly: true,
  defer: 'ephemeral',
  async execute({ interaction, client }) {
    const manager = lavalink();
    if (!manager || !nodeReady()) throw new UserError('Voice is unavailable right now. Try again in a minute.');
    const member = interaction.member as GuildMember;
    const existing = manager.getPlayer(interaction.guildId!);
    const problem = voiceCheck(member, existing, false);
    if (problem) throw new UserError(problem);
    const channel = member.voice.channel!;
    if (existing?.connected) {
      throw new UserError(modeOf(existing) === 'tts' ? `I'm already in <#${channel.id}> in TTS mode.` : `I'm already in <#${channel.id}> playing music. Use \`/tts on\` to switch to TTS mode.`);
    }

    if ((await ttsSettings(interaction.guildId!)).enabled) {
      await joinForTts(client, interaction);
      return interaction.editReply({ embeds: [embed('music').setTitle(`${titleIcon('music')} Join`).setDescription([
        `${icon('success')} Joined <#${channel.id}> in **TTS mode**.`,
        messageContentAvailable() ? 'Messages typed by people in this voice channel are read aloud. `/play` switches to music.' : "-# Reading chat automatically is waiting for Discord's approval. Until then, use `/tts say`. `/play` switches to music.",
      ].join('\n'))] });
    }

    // TTS is off in this server: join for music, as before
    const perms = interaction.guild!.members.me ? channel.permissionsFor(interaction.guild!.members.me) : null;
    if (!perms?.has(PermissionFlagsBits.Connect) || !perms.has(PermissionFlagsBits.Speak)) throw new UserError(`I need permission to connect and speak in <#${channel.id}>.`);
    const player = existing ?? startPlayer(manager, interaction.guildId!, channel.id, interaction.channelId, interaction.user.id);
    await player.connect();
    scheduleIdleLeave(client, interaction.guildId!);
    return interaction.editReply({ embeds: [embed('music').setTitle(`${titleIcon('music')} Join`).setDescription(
      `${icon('success')} Joined <#${channel.id}>. Use \`/play\` to start the music.\n-# I'll leave if nothing plays within ${musicRules.idleLeaveMs / 60_000} minutes.`,
    )] });
  },
});
