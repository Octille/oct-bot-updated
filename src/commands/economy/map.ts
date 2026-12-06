import { SlashCommandBuilder } from 'discord.js';
import { defineCommand } from '../../framework/types';
import { getProfile } from '../../services/economy';
import { noteMapOpened } from '../../services/townsfolk';
import { replyWithScreen } from '../../ui/open';

export default defineCommand({
  data: new SlashCommandBuilder().setName('map').setDescription("Oct's Island: your areas, what opens the next one, and a shortcut to go there"),
  category: 'economy',
  defer: 'ephemeral',
  async execute({ interaction }) {
    // Opening the map is the prologue's last step (content/townsfolk.ts)
    await noteMapOpened(interaction.user.id, interaction.guildId);
    await replyWithScreen(interaction, 'map', await getProfile(interaction.user.id));
  },
});
