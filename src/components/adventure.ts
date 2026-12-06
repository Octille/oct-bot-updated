import { MessageFlags, type ButtonInteraction, type ChatInputCommandInteraction, type MessageComponentInteraction } from 'discord.js';
import type { SkillId } from '../content/skills';
import { defineComponent } from '../framework/types';
import { UserError } from '../lib/errors';
import { icon } from '../lib/icons';
import { activeRun, ADVENTURE_KEY, armTimer, choose, finishedRun, startRun, type Run } from '../services/adventures';
import * as cooldowns from '../services/cooldowns';
import { noteUse } from '../services/commandStats';
import { getProfile, type Profile } from '../services/economy';
import { addWish } from '../services/wishlist';
import { pickerView, shareView, stepView, summaryView, timedOutView } from '../ui/adventureRun';
import { render } from '../ui/screens';
import { lastVisit } from '../ui/screens/map';
import type { Choice } from '../game/adventure';

/**
 * Adventure buttons: `av:<owner>:<action>:<args>` (ui/adventureRun.ts). Runs are private replies; a step that
 * isn't answered in 90 s ends the run (everything found so far is already granted).
 */
const SKILLS: readonly SkillId[] = ['fish', 'mine', 'hunt', 'dig'];

/** The picker, with the last area you went to (or the first open one) chosen. */
export async function adventurePicker(userId: string, p: Profile, chosen?: { skill: SkillId; tier: number } | null, note?: string) {
  return pickerView(userId, p, chosen ?? lastVisitArea(p), await cooldowns.expiry(userId, ADVENTURE_KEY), note);
}
const lastVisitArea = (p: Profile) => {
  const h = lastVisit(p);
  return h ? { skill: h.region, tier: h.tier } : null;
};

/** Shows a run's current screen and (re)arms its step timer, which edits the message if the step times out. */
async function showRun(interaction: MessageComponentInteraction, run: Run): Promise<void> {
  const p = await getProfile(run.userId);
  if (run.ended === 'timeout') {
    await interaction.update(timedOutView(run, await cooldowns.expiry(run.userId, ADVENTURE_KEY)));
    return;
  }
  if (run.ended === 'done') {
    await interaction.update(summaryView(run, p, await cooldowns.expiry(run.userId, ADVENTURE_KEY)));
    return;
  }
  await interaction.update(stepView(run, p));
  armTimer(run, async (r) => {
    await interaction.editReply(timedOutView(r, await cooldowns.expiry(r.userId, ADVENTURE_KEY).catch(() => null))).catch(() => undefined);
  });
}

export const adventureHandler = defineComponent({
  prefix: 'av',
  async execute({ interaction, id, profile }) {
    const [action = '', ...args] = id.args;
    const userId = interaction.user.id;
    try {
      if (action === 'pick' && interaction.isButton()) {
        await interaction.update(await adventurePicker(userId, profile));
        return;
      }
      if (action === 'sel' && interaction.isStringSelectMenu()) {
        const [skill, tier] = (interaction.values[0] ?? '').split('.');
        const chosen = SKILLS.includes(skill as SkillId) ? { skill: skill as SkillId, tier: Number(tier) || 1 } : null;
        await interaction.update(await adventurePicker(userId, profile, chosen));
        return;
      }
      if (action === 'map' && interaction.isButton()) {
        await interaction.update(render('map', {
          owner: userId, origin: 'c', profile: await getProfile(userId), userName: interaction.user.globalName ?? interaction.user.username, town: interaction.guild?.name,
        }));
        return;
      }
      if (action === 'go' && interaction.isButton()) {
        const [skill, tier] = args;
        if (!SKILLS.includes(skill as SkillId)) return;
        const live = activeRun(userId);
        if (live) {
          await showRun(interaction, live);
          return;
        }
        const run = await startRun(userId, skill as SkillId, Number(tier) || 1, interaction.guildId);
        await showRun(interaction, run);
        return;
      }
      if (action === 'c' && interaction.isButton()) {
        const [runId = '', step = '0', choice = 'safe'] = args;
        const run = await choose(userId, runId, Number(step), choice as Choice);
        await showRun(interaction, run);
        return;
      }
      if (action === 'wish' && interaction.isButton()) {
        const run = activeRun(userId) ?? finishedRun(args[0] ?? '');
        if (!run?.lore || run.id !== args[0]) return;
        await addWish(userId, run.lore.itemId, interaction.guildId);
        run.lore.added = true;
        await showRun(interaction, run);
        return;
      }
      if (action === 'share' && interaction.isButton()) {
        const run = finishedRun(args[0] ?? '');
        if (!run || run.shared || run.ended !== 'done') {
          await interaction.reply({ content: `${icon('warning')} That adventure can't be shared any more.`, flags: MessageFlags.Ephemeral });
          return;
        }
        run.shared = true;
        await showRun(interaction, run);
        // Public, only because they pressed Share; never pings anyone
        await interaction.followUp({ ...shareView(run, interaction.user.globalName ?? interaction.user.username), allowedMentions: { parse: [] } });
        noteUse('adventure.share', { userId, guildId: interaction.guildId });
        return;
      }
    } catch (err) {
      if (!(err instanceof UserError)) throw err;
      const p = await getProfile(userId);
      if (interaction.isButton() || interaction.isStringSelectMenu()) await interaction.update(await adventurePicker(userId, p, null, `${icon('error')} ${err.message}`));
    }
  },
});

/** /adventure: the picker as a private reply. */
export async function replyWithAdventure(interaction: ChatInputCommandInteraction | ButtonInteraction, p: Profile): Promise<void> {
  const payload = await adventurePicker(interaction.user.id, p);
  if (interaction.deferred || interaction.replied) await interaction.editReply(payload);
  else await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
}
