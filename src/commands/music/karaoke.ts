import { ButtonStyle, ContainerBuilder, MessageFlags, SlashCommandBuilder, TextDisplayBuilder, type GuildMember } from 'discord.js';
import { BRAND } from '../../content/icons';
import { defineCommand } from '../../framework/types';
import { makeId } from '../../lib/customId';
import { UserError } from '../../lib/errors';
import { icon, titleIcon } from '../../lib/icons';
import { karaokeSession } from '../../music/karaoke';
import { beginKaraoke } from '../../music/karaokeLive';
import { musicPreflight, leaveTtsFor, placePanel, playerFor } from '../../music/preflight';
import { lavalink } from '../../music/manager';
import { modeOf } from '../../tts/state';
import { btn, row } from '../../ui/kit';

/** A private note in our style. */
export const karaokeNote = (line: string, rows: ReturnType<typeof row>[] = []) => ({
  components: [new ContainerBuilder().setAccentColor(BRAND).addTextDisplayComponents(new TextDisplayBuilder().setContent(`-# ${titleIcon('karaoke')} Karaoke\n${line}`)).addActionRowComponents(...rows)],
  flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
  allowedMentions: { parse: [] },
});

/** /karaoke: karaoke on the server's music player, in the member's voice channel (music/karaokeLive.ts). */
export default defineCommand({
  data: new SlashCommandBuilder().setName('karaoke').setDescription('Start karaoke in your voice channel: sign up, sing, vote'),
  category: 'music',
  guildOnly: true,
  async execute({ interaction, client }) {
    const guild = interaction.guild!;
    const member = interaction.member as GuildMember;
    const running = karaokeSession(guild.id);
    if (running) throw new UserError(`Karaoke is already on. Its panel is in <#${running.textChannelId}>.`);
    // The same checks as /play: music is up, the right voice channel, permissions, the TTS /leave rule
    const { fromTts } = musicPreflight(client, member, guild);
    const existing = lavalink()?.getPlayer(guild.id);
    if (existing?.connected && modeOf(existing) === 'music' && (existing.queue.current || existing.queue.tracks.length)) {
      return interaction.reply(karaokeNote('Music is playing. Replace the current queue with karaoke?', [row(
        btn(makeId('ko', interaction.user.id, 'replace', 'yes'), 'Yes, start karaoke', ButtonStyle.Danger),
        btn(makeId('ko', interaction.user.id, 'replace', 'no'), 'Cancel', ButtonStyle.Secondary),
      )]));
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const { player } = playerFor(member, guild, interaction.channelId);
    const panelNote = placePanel(player, guild, member, interaction.channelId, interaction.appPermissions);
    await leaveTtsFor(client, player, interaction.user.id, fromTts);
    await beginKaraoke(client, player, member, player.textChannelId ?? interaction.channelId);
    await interaction.editReply(karaokeNote(`${icon('success')} Karaoke is on. Everyone signs up with **Sign up** on the panel, then you press **Start**.${panelNote ? `\n${icon('warning')} ${panelNote}` : ''}`));
  },
});
