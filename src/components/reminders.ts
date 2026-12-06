import { noteUse } from '../services/commandStats';
import { defineComponent } from '../framework/types';
import { icon } from '../lib/icons';
import { setReminders, setTimerReminder } from '../services/reminders';

/** "Turn off reminders" in a reminder DM: `rm:<userId>:off`. */
export const remindersHandler = defineComponent({
  prefix: 'rm',
  async execute({ interaction, id }) {
    if (!interaction.isButton()) return;
    // rm:<user>:off (daily/weekly), rm:<user>:garden, rm:<user>:pet
    const kind = id.args[0];
    if (kind === 'garden' || kind === 'pet') {
      await setTimerReminder(interaction.user.id, kind, false);
      noteUse(`remind.off.${kind}`, { userId: interaction.user.id });
      await interaction.update({ content: `${icon('success')} ${kind === 'garden' ? 'Garden' : 'Pet'} reminders are off. Turn them back on in \`/remind\`.`, embeds: [], components: [] });
      return;
    }
    await setReminders(interaction.user.id, false);
    await interaction.update({ content: `${icon('success')} Reminders are off. Turn them back on in \`/remind\`.`, embeds: [], components: [] });
  },
});
