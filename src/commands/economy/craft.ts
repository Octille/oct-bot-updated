import { SlashCommandBuilder } from 'discord.js';
import { defineCommand } from '../../framework/types';
import { replyWithScreen } from '../../ui/open';

export default defineCommand({
  data: new SlashCommandBuilder().setName('craft').setDescription('Craft tools, consumables and cosmetics from materials and coins')
    .addStringOption((o) => o.setName('tab').setDescription('What to craft').addChoices(
      { name: 'Tools', value: 'tools' }, { name: 'Consumables', value: 'items' }, { name: 'Cosmetics', value: 'looks' },
    )),
  category: 'economy',
  async execute({ interaction, profile }) {
    await replyWithScreen(interaction, `craft.${interaction.options.getString('tab') ?? 'tools'}`, profile);
  },
});
