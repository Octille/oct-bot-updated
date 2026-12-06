import type { Client } from 'discord.js';
import { embed } from '../lib/embeds';
import { titleIcon } from '../lib/icons';
import { makeId } from '../lib/customId';
import { logError, logInfo } from '../lib/logger';
import { claimDuePings, claimDueReminders, noteReminderSent, setReminders } from '../services/reminders';
import { getItem } from '../content/items';
import { noteUse } from '../services/commandStats';
import { claimDueVoteReminders } from '../services/votes';
import { VOTE_URL } from '../content/votes';
import { ButtonBuilder, ButtonStyle } from 'discord.js';
import { User } from '../models/User';
import { btn, ids, MAIN, NAV, row } from '../ui/kit';
import type { Job } from './index';

/** Hourly: DM players who asked for reminders when their daily/weekly is waiting. */
export const remindersJob: Job = {
  name: 'dm-reminders',
  schedule: '5 * * * *',
  async run(client: Client<true>) {
    const due = await claimDueReminders();
    let sent = 0;
    for (const r of due) {
      try {
        const user = await client.users.fetch(r.userId);
        const daily = r.kind === 'daily';
        await user.send({
          embeds: [embed('economy').setTitle(`${titleIcon('reminder')} ${daily ? 'Your daily is ready' : 'Your weekly is ready'}`).setDescription(daily
            ? (r.streak ? `You're on a **${r.streak}-day streak**. Claim before 00:00 UTC to keep it going.` : 'Claim it before 00:00 UTC.')
            : 'Your weekly reward is waiting.')],
          components: [row(
            btn(ids.go(r.userId, daily ? 'daily' : 'weekly'), daily ? 'Claim daily' : 'Claim weekly', MAIN),
            btn(makeId('rm', r.userId, 'off'), 'Turn off reminders', NAV),
          )],
        });
        sent++;
        await noteReminderSent(r.userId);
      } catch (err) {
        // DMs closed (50007) or the account is gone (10013): stop trying
        const code = (err as { code?: number }).code;
        if (code === 50007 || code === 10013) await setReminders(r.userId, false);
        else logError('dm reminder', err);
      }
    }
    if (due.length) logInfo('reminders', `Sent ${sent} of ${due.length} reminder(s)`);

    // top.gg: "you can vote again" for players who opted in (/vote)
    for (const userId of await claimDueVoteReminders()) {
      try {
        const user = await client.users.fetch(userId);
        await user.send({
          embeds: [embed('economy').setTitle(`${titleIcon('badge_vote')} You can vote again`).setDescription('Vote for OctBot on top.gg for another Vote Crate and to keep your vote streak going.')],
          components: [row(new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(VOTE_URL).setLabel('Vote on top.gg'), btn(makeId('vt', userId, 'remindoff'), 'Turn off vote reminders', NAV))],
        });
      } catch (err) {
        const code = (err as { code?: number }).code;
        if (code === 50007 || code === 10013) await User.updateOne({ _id: userId }, { $set: { 'settings.voteReminders': false } });
        else logError('vote reminder', err);
      }
    }
  },
};

/** Every 10 minutes: pings players asked for ("ping me when ready" on /garden, "when back" on /pet). */
export const timerRemindersJob: Job = {
  name: 'pings',
  schedule: '*/10 * * * *',
  async run(client: Client<true>) {
    for (const r of await claimDuePings()) {
      try {
        const user = await client.users.fetch(r.userId);
        const garden = r.kind === 'garden';
        const names = [...new Set(r.crops ?? [])].map((id) => getItem(id)?.name ?? id);
        await user.send({
          embeds: [embed('economy').setTitle(`${titleIcon('reminder')} ${garden ? `${names.length === 1 ? names[0] : 'Your crops'} ${names.length === 1 ? 'is' : 'are'} ready` : `${r.petName} is back`}`).setDescription(garden
            ? `${names.join(', ')} ${names.length === 1 ? 'is' : 'are'} ready to harvest in /garden. Ready crops wait a while, then wilt to half value.`
            : `${r.petName} is back from the expedition with loot. Collect it in /pet.`)],
          components: [row(
            btn(ids.go(r.userId, garden ? 'garden' : 'pet'), garden ? 'Open garden' : 'Open pet', MAIN),
            btn(makeId('rm', r.userId, r.kind), 'Off', NAV),
            btn(makeId('rm', r.userId, 'nopings'), "Don't offer pings", NAV),
          )],
        });
        noteUse(`remind.sent.${r.kind}`, { userId: r.userId });
      } catch (err) {
        const code = (err as { code?: number }).code;
        if (code !== 50007 && code !== 10013) logError('ping', err);
      }
    }
  },
};
