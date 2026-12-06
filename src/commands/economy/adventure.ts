import { SlashCommandBuilder } from 'discord.js';
import { defineCommand } from '../../framework/types';
import { replyWithScreen } from '../../ui/open';

export default defineCommand({
  data: new SlashCommandBuilder().setName('adventure').setDescription("The townsfolk of Oct's Island: their errands, and what they teach you"),
  category: 'economy',
  // /adventure is Phase 3's; the townsfolk live in the journal (Quests & townsfolk › Townsfolk)
  hidden: true,
  defer: 'ephemeral',
  async execute({ interaction, profile }) {
    await replyWithScreen(interaction, 'adv', profile);
  },
});
