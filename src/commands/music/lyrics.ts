import { SlashCommandBuilder } from 'discord.js';
import { defineCommand } from '../../framework/types';
import { lyricsFor } from '../../music/lyricsLookup';
import { suggest } from '../../music/suggest';

/** /lyrics: lyrics from LRCLIB for a song, or the one playing here (only you see them). */
export default defineCommand({
  data: new SlashCommandBuilder().setName('lyrics').setDescription("Lyrics for a song, or the one that's playing")
    .addStringOption((o) => o.setName('song').setDescription('Song name (leave empty for the song playing now)').setMaxLength(200).setAutocomplete(true)),
  category: 'music',
  defer: 'ephemeral',
  async autocomplete(interaction) {
    // The same suggestions as /play, by their text ("Title - Artist [m:ss]"), which /lyrics reads back
    const choices = await suggest(interaction.options.getFocused());
    await interaction.respond(choices.map((c) => ({ name: c.name, value: c.name.slice(0, 100) }))).catch(() => undefined);
  },
  async execute({ interaction, client }) {
    const reply = await lyricsFor(client, interaction.guild, interaction.user.id, interaction.options.getString('song')?.trim() || null);
    await interaction.editReply({ components: reply.components, flags: reply.flags as never, allowedMentions: reply.allowedMentions });
  },
});
