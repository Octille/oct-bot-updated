import type { GuildMember } from 'discord.js';
import { defineComponent } from '../framework/types';
import { UserError } from '../lib/errors';
import { stop } from '../music/actions';
import { lavalink, leaveCheck } from '../music/manager';
import { isTtsPanel } from '../tts/mode';
import { modeOf } from '../tts/state';

/** The TTS panel's Leave button (`tts:*:leave`): the /leave rule. */
export const ttsPanelHandler = defineComponent({
  prefix: 'tts',
  async execute({ interaction, id, client }) {
    if (!interaction.isButton() || id.args[0] !== 'leave') return;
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
