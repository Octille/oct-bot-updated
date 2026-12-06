import { SlashCommandBuilder } from 'discord.js';
import { defineCommand } from '../../framework/types';
import { livePages } from '../../content/collection';
import { claimBookRewards } from '../../services/collection';
import { noteUse } from '../../services/commandStats';
import { getProfile } from '../../services/economy';
import { bookView } from '../../ui/book';

export default defineCommand({
  data: new SlashCommandBuilder()
    .setName('collection')
    .setDescription('Your collection book: every fish, animal, gem and treasure you have found')
    .addStringOption((o) => o.setName('page').setDescription('Which page').addChoices(
      ...livePages().map((p) => ({ name: p.title, value: p.id })),
      { name: 'Sets', value: 'sets' },
    ))
    .addUserOption((o) => o.setName('user').setDescription("Someone else's book")),
  category: 'economy',
  async execute({ interaction, profile }) {
    const target = interaction.options.getUser('user') ?? interaction.user;
    const view = interaction.options.getString('page') ?? 'fish';
    await interaction.deferReply();
    noteUse('book.open', { userId: interaction.user.id, guildId: interaction.guildId });
    if (target.id === interaction.user.id) {
      // Rewards that are due (also from the backfill) pay out when you open your book
      const notes = await claimBookRewards(interaction.user.id, profile, interaction.guildId);
      const p = notes.length ? await getProfile(interaction.user.id) : profile;
      await interaction.editReply(await bookView(interaction.user.id, p, target.displayName, view, 0, notes));
      return;
    }
    if (target.bot) {
      await interaction.editReply({ content: "Bots don't collect things." });
      return;
    }
    await interaction.editReply(await bookView(interaction.user.id, await getProfile(target.id), target.displayName, view));
  },
});
