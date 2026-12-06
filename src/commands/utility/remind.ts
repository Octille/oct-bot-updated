import { SlashCommandBuilder } from 'discord.js';
import { defineCommand } from '../../framework/types';
import { replyWithScreen } from '../../ui/open';

export default defineCommand({
  data: new SlashCommandBuilder().setName('remind').setDescription('Choose which reminders I DM you (daily, garden, pet) and your time zone'),
  category: 'economy',
  async execute({ interaction, profile }) {
    await replyWithScreen(interaction, 'remind', profile);
  },
});
