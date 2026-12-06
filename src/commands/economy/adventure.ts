import { SlashCommandBuilder } from 'discord.js';
import { defineCommand } from '../../framework/types';
import { replyWithAdventure } from '../../components/adventure';

export default defineCommand({
  data: new SlashCommandBuilder().setName('adventure').setDescription('A short adventure in one of your open areas, with a townsperson as your guide'),
  category: 'economy',
  defer: 'ephemeral',
  async execute({ interaction, profile }) {
    await replyWithAdventure(interaction, profile);
  },
});
