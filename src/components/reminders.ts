import { noteUse } from '../services/commandStats';
import { defineComponent } from '../framework/types';
import { icon } from '../lib/icons';
import { cancelPing, setReminders } from '../services/reminders';
import { User } from '../models/User';

/** "Turn off reminders" in a reminder DM: `rm:<userId>:off`. */
export const remindersHandler = defineComponent({
  prefix: 'rm',
  async execute({ interaction, id }) {
    if (!interaction.isButton()) return;
    // rm:<user>:off (daily/weekly), rm:<user>:garden / pet (cancel that ping), rm:<user>:nopings
    const kind = id.args[0];
    if (kind === 'garden' || kind === 'pet') {
      await cancelPing(interaction.user.id, kind);
      noteUse(`remind.off.${kind}`, { userId: interaction.user.id });
      await interaction.update({ content: `${icon('success')} Ping cancelled.`, embeds: [], components: [] });
      return;
    }
    if (kind === 'nopings') {
      await User.updateOne({ _id: interaction.user.id }, { $set: { 'settings.noPings': true } });
      noteUse('remind.off.pings', { userId: interaction.user.id });
      await interaction.update({ content: `${icon('success')} I won't offer pings any more.`, embeds: [], components: [] });
      return;
    }
    await setReminders(interaction.user.id, false);
    await interaction.update({ content: `${icon('success')} Reminders are off. Turn them back on in \`/quests\`.`, embeds: [], components: [] });
  },
});
