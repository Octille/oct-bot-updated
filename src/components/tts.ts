import { AttachmentBuilder, MessageFlags, type GuildMember } from 'discord.js';
import { defineComponent } from '../framework/types';
import { UserError } from '../lib/errors';
import { stop } from '../music/actions';
import { lavalink, leaveCheck } from '../music/manager';
import { isTtsPanel, previewVoice } from '../tts/mode';
import { voiceFor, voiceLabel } from '../content/ttsVoices';
import { modeOf } from '../tts/state';

/** The TTS panel's Leave button (`tts:*:leave`): the /leave rule. /tts voice's Preview (`tts:<user>:preview:<voice>`). */
export const ttsPanelHandler = defineComponent({
  prefix: 'tts',
  async execute({ interaction, id, client }) {
    if (!interaction.isButton()) return;
    if (id.args[0] === 'preview') {
      const voice = voiceFor(id.args[1]);
      const member = interaction.member as GuildMember | null;
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const got = await previewVoice(client, interaction.guildId, interaction.user.id, member?.voice?.channelId ?? null, voice.key);
      if (got === 'busy') throw new UserError('One preview every few seconds, please.');
      if (got === 'missing') throw new UserError(`**${voiceLabel(voice)}** is still being downloaded. Try again in a few minutes.`);
      if (!got) throw new UserError("Text-to-speech isn't working right now. Try again in a minute.");
      if (got === 'voice') return void (await interaction.editReply(`🔊 Playing **${voiceLabel(voice)}** in the voice channel.`));
      const note = got.fallback ? `\n-# The standard voices aren't answering right now, so this is the voice used meanwhile: ${voiceLabel(voiceFor(got.fallback))}.` : '';
      await interaction.editReply({ content: `🔊 **${voiceLabel(voice)}**${note}`, files: [new AttachmentBuilder(got.wav, { name: `${voice.key}-preview.wav` })] });
      return;
    }
    if (id.args[0] !== 'leave') return;
    const player = lavalink()?.getPlayer(interaction.guildId ?? '');
    if (!player || modeOf(player) !== 'tts' || !isTtsPanel(player.guildId, interaction.message.id)) {
      await interaction.update({ components: [] });
      return;
    }
    const blocked = leaveCheck(client, interaction.member as GuildMember, player);
    if (blocked) throw new UserError(blocked);
    await interaction.deferUpdate();
    await stop(player);
  },
});
