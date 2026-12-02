import { SlashCommandBuilder } from 'discord.js';
import { defineCommand } from '../../framework/types';
import { partyProgress } from '../../services/votes';
import { voteScreen } from '../../ui/vote';

/** /vote: vote for OctBot on top.gg (only ever a bonus), with the streak, this month's badge and the server's party. */
export default defineCommand({
  data: new SlashCommandBuilder().setName('vote').setDescription('Vote for OctBot on top.gg for a Vote Crate (your streak and rewards)'),
  category: 'economy',
  async execute({ interaction, profile }) {
    const party = interaction.guildId ? await partyProgress(interaction.guildId) : null;
    await interaction.reply(voteScreen({
      userId: interaction.user.id,
      vote: profile.vote,
      remindersOn: !!profile.settings?.voteReminders,
      voteCrates: (profile.inventory as Record<string, number> | undefined)?.crate_vote ?? 0,
      party,
    }));
  },
});
