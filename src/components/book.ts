import { defineComponent } from '../framework/types';
import { getProfile } from '../services/economy';
import { noteUse } from '../services/commandStats';
import { bookView } from '../ui/book';

/** Collection book buttons: `bk:<viewer>:<book owner>:<page id | sets>:<part>[:prev|next]` (ui/book.ts). */
export const bookHandler = defineComponent({
  prefix: 'bk',
  async execute({ interaction, id }) {
    if (!interaction.isButton()) return;
    const [owner, view = 'fish', part = '0'] = id.args;
    if (!owner) return;
    await interaction.deferUpdate();
    // Opened from the fishdex: counts as opening the book
    if (interaction.message.attachments.size === 0) noteUse('book.open', { userId: interaction.user.id, guildId: interaction.guildId });
    const p = await getProfile(owner);
    const name = owner === interaction.user.id ? interaction.user.displayName : (await interaction.client.users.fetch(owner).catch(() => null))?.displayName ?? 'Someone';
    await interaction.editReply(await bookView(interaction.user.id, p, name, view, Number(part) || 0));
  },
});
