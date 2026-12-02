import { ActionRowBuilder, ModalBuilder, SlashCommandBuilder, TextInputBuilder, TextInputStyle, type ModalActionRowComponentBuilder } from 'discord.js';
import { defineCommand } from '../../framework/types';
import { makeId } from '../../lib/customId';
import { UserError } from '../../lib/errors';
import { feedbackLimiter, feedbackRules } from '../../services/feedback';

/** /feedback: a short form; what's typed goes to the developer's feedback channel (components/feedback.ts). */
export default defineCommand({
  data: new SlashCommandBuilder().setName('feedback').setDescription('Report a bug or suggest something to the developer'),
  category: 'utility',
  defer: false,
  async execute({ interaction }) {
    // Counted when the form opens, so nobody types a long report only to be told to wait
    if (!feedbackLimiter.allow(interaction.user.id)) throw new UserError(`You can send ${feedbackRules.perHour} reports an hour. Try again a bit later.`);
    const field = (id: string, label: string, placeholder: string, required: boolean) => new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(
      new TextInputBuilder().setCustomId(id).setLabel(label).setPlaceholder(placeholder).setStyle(TextInputStyle.Paragraph).setRequired(required).setMaxLength(feedbackRules.maxLength));
    await interaction.showModal(new ModalBuilder().setCustomId(makeId('fb', interaction.user.id, 'send')).setTitle('Feedback for OctBot').addComponents(
      field('happened', 'What happened?', 'e.g. /fish said I had no rod after I bought one', true),
      field('expected', 'What did you expect?', 'e.g. to go fishing with the new rod', false),
    ));
  },
});
