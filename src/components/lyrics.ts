import { MessageFlags } from 'discord.js';
import { defineComponent } from '../framework/types';
import { UserError } from '../lib/errors';
import { lyricsFor } from '../music/lyricsLookup';
import { lyricsPage } from '../music/lyricsView';

/** Lyrics buttons: `ly:*:np` (the panel's Lyrics button: what's playing) and `ly:<owner>:pg:<key>:<page>` (Back/Next). */
export const lyricsHandler = defineComponent({
  prefix: 'ly',
  async execute({ interaction, id, client }) {
    if (!interaction.isButton()) return;
    const [action, key, page] = id.args;
    if (action === 'np') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const reply = await lyricsFor(client, interaction.guild, interaction.user.id, null);
      await interaction.editReply({ components: reply.components, flags: reply.flags as never, allowedMentions: reply.allowedMentions });
      return;
    }
    if (action !== 'pg') return;
    const view = lyricsPage(key ?? '', Number(page) || 0);
    if (!view) throw new UserError('Those lyrics expired. Run `/lyrics` again.');
    await interaction.update({ components: view.components, flags: MessageFlags.IsComponentsV2 });
  },
});
