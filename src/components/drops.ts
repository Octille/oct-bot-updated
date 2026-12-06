import { MessageFlags } from 'discord.js';
import { defineComponent } from '../framework/types';
import { icon } from '../lib/icons';
import { UserError } from '../lib/errors';
import { grabDrop } from '../services/drops';
import { droppedView } from '../ui/dropViews';
import { wishHits } from '../services/wishlist';
import { noteUse } from '../services/commandStats';

/** "Grab it" on a chat drop: `dg:*:<dropId>`. Anyone can press it; the first valid grab wins. */
export const dropHandler = defineComponent({
  prefix: 'dg',
  async execute({ interaction, id, profile }) {
    if (!interaction.isButton()) return;
    try {
      const drop = await grabDrop(id.args[0]!, interaction.user.id, new Date(interaction.createdTimestamp));
      // Book wishlist (services/wishlist.ts): the grab says so when it was on the grabber's wishlist
      const wish = drop.item ? wishHits(profile, [drop.item]).length > 0 : false;
      if (wish) noteUse('wishlist.hit', { userId: interaction.user.id, guildId: interaction.guildId });
      await interaction.update({ ...droppedView(drop, interaction.user.id, wish), allowedMentions: { parse: [] } });
    } catch (err) {
      if (!(err instanceof UserError)) throw err;
      await interaction.reply({ content: `${icon('error')} ${err.message}`, flags: MessageFlags.Ephemeral });
    }
  },
});
