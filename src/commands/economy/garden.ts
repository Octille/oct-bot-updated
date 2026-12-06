import { SlashCommandBuilder } from 'discord.js';
import { defineCommand } from '../../framework/types';
import { replyWithScreen } from '../../ui/open';

export default defineCommand({
  data: new SlashCommandBuilder().setName('garden').setDescription('Plant seeds, water and harvest crops (they grow while you\'re away)'),
  category: 'economy',
  async execute({ interaction, profile }) {
    await replyWithScreen(interaction, 'garden', profile);
  },
});
