import { SlashCommandBuilder } from 'discord.js';
import { defineCommand } from '../../framework/types';
import { winterScreen } from '../../ui/winter';

/** /winter: the winter 2026 event and its snowflake shop (content/winter.ts). */
export default defineCommand({
  data: new SlashCommandBuilder().setName('winter').setDescription('The winter event: your snowflakes and the snowflake shop'),
  category: 'events',
  async execute({ interaction, profile }) {
    const inv = (profile.inventory ?? {}) as Record<string, number>;
    await interaction.reply(winterScreen({ userId: interaction.user.id, snowflakes: inv.snowflake ?? 0, owned: [...(profile.cosmetics?.owned ?? [])] }));
  },
});
