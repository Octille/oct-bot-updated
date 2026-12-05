import { MessageFlags, PermissionFlagsBits } from 'discord.js';
import { defineComponent } from '../framework/types';
import { launchCommand } from '../framework/launch';
import { embed } from '../lib/embeds';
import { icon } from '../lib/icons';
import { WELCOME_CHESTS } from '../content/welcomeBack';
import { skipStarter } from '../services/starter';
import { claimChest } from '../services/welcomeBack';
import { hintsOff } from '../services/hints';
import { btn, ids, NAV, row } from '../ui/kit';

/** Getting started's Skip button (`start:<owner>:skip`). */
export const starterHandler = defineComponent({
  prefix: 'start',
  async execute({ interaction, id }) {
    if (!interaction.isButton() || id.args[0] !== 'skip') return;
    await skipStarter(interaction.user.id);
    await interaction.update({ embeds: [embed('success').setDescription('Getting started skipped. `/menu` shows everything you can do.')], components: [] });
  },
});

/** The welcome-back chest's Claim button (`wb:<owner>:claim`). */
export const welcomeChestHandler = defineComponent({
  prefix: 'wb',
  async execute({ interaction, id }) {
    if (!interaction.isButton() || id.args[0] !== 'claim') return;
    const tier = await claimChest(interaction.user.id);
    await interaction.update({
      embeds: [embed('success').setDescription(`${icon('success')} **${WELCOME_CHESTS[tier].label} claimed!** The crate is in your inventory; open it from \`/inventory\`.`)],
      components: [row(btn(ids.go(interaction.user.id, 'menu'), 'Menu', NAV))],
    });
  },
});

/** The server welcome's "Setup in Discord" button (`welcome:*:setup`): /settings, for Manage Server only. */
export const serverWelcomeHandler = defineComponent({
  prefix: 'welcome',
  async execute({ interaction, id }) {
    if (!interaction.isButton() || id.args[0] !== 'setup') return;
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      await interaction.reply({ content: `${icon('warning')} Setup needs the **Manage Server** permission. Anyone can start with \`/menu\`.`, flags: MessageFlags.Ephemeral });
      return;
    }
    await launchCommand('settings', interaction);
  },
});

/** An economy hint's "Don't show these" (`hint:<owner>:off`): no more hints for this player. */
export const hintOffHandler = defineComponent({
  prefix: 'hint',
  async execute({ interaction, id }) {
    if (!interaction.isButton() || id.args[0] !== 'off') return;
    await hintsOff(interaction.user.id);
    await interaction.update({ embeds: [embed('success').setDescription("Got it: no more tips. Servers can turn them off for everyone in `/settings` → General.")], components: [] });
  },
});
