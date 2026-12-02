import { MessageFlags, type ButtonInteraction } from 'discord.js';
import { defineComponent } from '../framework/types';
import { embed } from '../lib/embeds';
import { UserError } from '../lib/errors';
import { getProfile } from '../services/economy';
import { useItem } from '../services/items';
import { creditVote, partyProgress, topggVoted, topggWeekend } from '../services/votes';
import { User } from '../models/User';
import { describeUse } from '../ui/screens/useResult';
import { describeVote, voteCrateFrames, voteScreen } from '../ui/vote';

/** The /vote screen again, with a note on top. */
async function refresh(interaction: ButtonInteraction, note?: string): Promise<void> {
  const profile = await getProfile(interaction.user.id);
  const party = interaction.guildId ? await partyProgress(interaction.guildId) : null;
  const view = voteScreen({
    userId: interaction.user.id, vote: profile.vote, remindersOn: !!profile.settings?.voteReminders,
    voteCrates: (profile.inventory as Record<string, number> | undefined)?.crate_vote ?? 0, party, note,
  });
  if (interaction.deferred || interaction.replied) await interaction.editReply(view);
  else await interaction.update(view);
}

/**
 * /vote buttons `vt:<owner>:<action>`: check (asks top.gg, for a missed webhook), open (Vote Crates,
 * with their own animation), remind (DM when a vote is open again). Also on the thank-you DM.
 */
export const voteHandler = defineComponent({
  prefix: 'vt',
  async execute({ interaction, id, client }) {
    if (!interaction.isButton()) return;
    const userId = interaction.user.id;
    const inDm = !interaction.guildId;

    switch (id.args[0]) {
      case 'check': {
        await interaction.deferUpdate();
        const voted = await topggVoted(userId);
        if (voted === null) return refresh(interaction, "Couldn't reach top.gg right now. Try again in a minute.");
        if (!voted) return refresh(interaction, "top.gg doesn't show a vote from you in the last 12 hours yet. Vote with the button, then check again.");
        const result = await creditVote(client, userId, { via: 'check', weekend: await topggWeekend() });
        if (!result.ok) return refresh(interaction, result.reason === 'counted' ? 'Your vote is already counted. Thanks!' : result.message);
        return refresh(interaction, `**Thanks for voting!**\n${describeVote(result.outcome)}`);
      }
      case 'open': {
        const owned = ((await getProfile(userId)).inventory as Record<string, number> | undefined)?.crate_vote ?? 0;
        if (!owned) throw new UserError("You don't have any Vote Crates. Vote on top.gg to get one.");
        const qty = Math.min(owned, 10);
        // The Vote Crate's own opening: a ballot box filling up
        if (inDm) await interaction.deferUpdate();
        else await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        for (const frame of voteCrateFrames) {
          await interaction.editReply({ embeds: [embed('economy').setTitle(`Opening ${qty} Vote Crate${qty === 1 ? '' : 's'}...`).setDescription(`# ${frame}`)], components: [] });
          await new Promise((r) => setTimeout(r, 500));
        }
        const result = await useItem(userId, 'crate_vote', qty);
        await interaction.editReply({ embeds: [embed('success').setTitle(`${qty} Vote Crate${qty === 1 ? '' : 's'} opened`).setDescription(describeUse(result))], components: [] });
        return;
      }
      case 'remind':
      case 'remindoff': {
        const profile = await getProfile(userId);
        const on = id.args[0] === 'remindoff' ? false : !profile.settings?.voteReminders;
        await User.updateOne({ _id: userId }, { $set: { 'settings.voteReminders': on } });
        if (id.args[0] === 'remindoff') {
          await interaction.update({ components: [] });
          await interaction.followUp({ content: "Vote reminders are off. Turn them on again in `/vote`.", flags: MessageFlags.Ephemeral });
          return;
        }
        return refresh(interaction, on ? "I'll DM you when you can vote again." : 'Vote reminders are off.');
      }
      default:
        return;
    }
  },
});
