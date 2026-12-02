import { MessageFlags } from 'discord.js';
import { env } from '../config/env';
import { defineComponent } from '../framework/types';
import { embed } from '../lib/embeds';
import { icon, titleIcon } from '../lib/icons';
import { logError } from '../lib/logger';
import { SUPPORT_SERVER } from '../content/support';

/**
 * The /feedback form (`fb:<owner>:send`): posted to FEEDBACK_CHANNEL_ID with who sent it, from which
 * server and when. Nothing is stored by the bot.
 */
export const feedbackHandler = defineComponent({
  prefix: 'fb',
  async execute({ interaction, client }) {
    if (!interaction.isModalSubmit()) return;
    const happened = interaction.fields.getTextInputValue('happened').trim();
    const expected = interaction.fields.getTextInputValue('expected').trim();
    const channel = env.FEEDBACK_CHANNEL_ID ? await client.channels.fetch(env.FEEDBACK_CHANNEL_ID).catch(() => null) : null;
    if (!channel?.isSendable()) {
      logError('feedback', new Error('FEEDBACK_CHANNEL_ID is not set or not reachable'));
      await interaction.reply({ content: "Couldn't send your feedback right now. Please try again later.", flags: MessageFlags.Ephemeral });
      return;
    }
    const where = interaction.guild ? `${interaction.guild.name} (\`${interaction.guild.id}\`)` : 'Direct messages';
    await channel.send({
      embeds: [embed('utility').setTitle(`${titleIcon('help')} Feedback`).setDescription([
        `**From:** ${interaction.user.tag} (<@${interaction.user.id}>, \`${interaction.user.id}\`)`,
        `**Server:** ${where}`,
        `**When:** <t:${Math.floor(Date.now() / 1000)}:f>`,
        '',
        `**What happened**\n${happened}`,
        expected ? `\n**Expected**\n${expected}` : '',
      ].join('\n').slice(0, 4000)).setTimestamp()],
      allowedMentions: { parse: [] },
    });
    await interaction.reply({ content: `${icon('success')} Thanks! Your feedback was sent to the developer.\n-# Want to chat or follow up? Join the support server: ${SUPPORT_SERVER}`, flags: MessageFlags.Ephemeral });
  },
});
