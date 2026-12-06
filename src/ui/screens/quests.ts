import { icon, titleIcon } from '../../lib/icons';
import { embed } from '../../lib/embeds';
import { bar, coins, num } from '../../lib/format';
import { UserError } from '../../lib/errors';
import { levelUpText } from '../../lib/ui';
import { questRerolls, questRewards, type QuestScope } from '../../content/quests';
import { itemName } from '../../content/items';
import { apply } from '../../services/economy';
import { unlockLevel } from '../../services/progression';
import { bonusName, claimBonus, claimQuest, nextReset, questDone, questLabel, questProgress, questSet, rerollQuest } from '../../services/quests';
import { ActionRowBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } from 'discord.js';
import { back, btn, ids, MAIN, NAV, row, select, type Payload, type ScreenCtx } from '../kit';
import { DAILY_LOCAL_HOUR, guessOffset, remindHour, utcHourForLocal } from '../../services/reminders';
import { noteUse } from '../../services/commandStats';
import type { ScreenModule } from './types';

function view(ctx: ScreenCtx, scope: QuestScope): Payload {
  const p = ctx.profile;
  const s = questSet(p, scope);
  const reward = questRewards[scope];
  const level = unlockLevel(p);
  const lines = s.list.map((q, i) => {
    const prog = questProgress(p, q);
    if (q.claimed) return `${icon('success')} ~~${questLabel(q)}~~`;
    if (questDone(p, q)) return `${icon('success')} **${questLabel(q)}** · ready to claim`;
    return `**${i + 1}.** ${questLabel(q)}\n-# ${bar(prog, q.target)} ${num(prog)} / ${num(q.target)}`;
  });
  const allClaimed = s.list.length > 0 && s.list.every((q) => q.claimed);
  const e = embed('economy').setTitle(`${titleIcon('quests')} Quests › ${scope === 'daily' ? 'Daily' : 'Weekly'}`).setDescription([
    ctx.note,
    `New ${scope} quests <t:${Math.floor(nextReset(scope).getTime() / 1000)}:R>.`,
    '',
    ...lines,
    '',
    `Each quest: **${coins(reward.coins(level))}** + ${reward.xp} XP · All three: **${bonusName(p, scope)}**${s.bonusClaimed ? ' (claimed)' : ''}`,
  ].filter((l) => l !== undefined).join('\n'))
    .setFooter({ text: `${questRerolls[scope] - s.rerolls} reroll left` });
  if (p.settings?.dmReminders) {
    const hour = remindHour(p.settings?.remindHour, p.streak?.lastDaily);
    const at = new Date(Math.floor(Date.now() / 86_400_000) * 86_400_000 + hour * 3_600_000);
    e.addFields({ name: 'DM reminders', value: `On: if your daily isn't claimed by <t:${Math.floor(at.getTime() / 1000)}:t>${p.settings?.remindHour === null || p.settings?.remindHour === undefined ? ' (when you usually claim)' : ''}` });
  }

  const claimables = s.list.map((q, i) => ({ q, i })).filter(({ q }) => !q.claimed && questDone(p, q));
  const actions = [
    ...claimables.map(({ i }) => btn(ids.act(ctx.owner, ctx.origin, `quests.${scope}`, 'claim', i), `Claim #${i + 1} · ${coins(reward.coins(level))}`, MAIN)),
    ...(allClaimed && !s.bonusClaimed ? [btn(ids.act(ctx.owner, ctx.origin, `quests.${scope}`, 'bonus'), `Open bonus · ${itemName(reward.bonus(level))}`, MAIN)] : []),
  ];
  const components = [];
  if (actions.length) components.push(row(...actions.slice(0, 5)));
  const rerollable = s.list.map((q, i) => ({ q, i })).filter(({ q }) => !q.claimed && !questDone(p, q));
  if (s.rerolls < questRerolls[scope] && rerollable.length) {
    components.push(select(ids.act(ctx.owner, ctx.origin, `quests.${scope}`, 'reroll'), 'Reroll a quest…', rerollable.map(({ q, i }) => ({
      label: `#${i + 1} ${questLabel(q)}`, value: String(i), description: 'Swap it for a different quest',
    }))));
  }
  components.push(row(
    back(ctx, null),
    btn(ids.nav(ctx.owner, ctx.origin, `quests.${scope === 'daily' ? 'weekly' : 'daily'}`), scope === 'daily' ? 'Weekly quests' : 'Daily quests', NAV),
    btn(ids.nav(ctx.owner, ctx.origin, 'adv'), 'Townsfolk', NAV),
    btn(ids.act(ctx.owner, ctx.origin, `quests.${scope}`, 'remind'), p.settings?.dmReminders ? 'Turn off reminders' : 'DM me reminders', NAV),
    ...(p.settings?.dmReminders ? [btn(ids.nav(ctx.owner, ctx.origin, `quests.${scope}.tz.${p.settings?.tzOffset ?? 0}`), 'Change my time', NAV)] : []),
  ));
  return { embeds: [e], components };
}

/** quests.daily · quests.weekly */
export const questsScreen: ScreenModule = {
  render(path, ctx) {
    const scope = path[1] === 'weekly' ? 'weekly' : 'daily';
    if (path[2] === 'tz') return timeView(ctx, scope, path[3] ?? '0');
    return view(ctx, scope);
  },

  async act(path, action, args, interaction, ctx) {
    const scope: QuestScope = path[1] === 'weekly' ? 'weekly' : 'daily';
    const here = `quests.${scope}`;
    try {
      switch (action) {
        case 'claim': {
          const r = await claimQuest(ctx.owner, scope, Number(args[0]));
          return { path: here, note: [`${icon('success')} Quest complete: **+${coins(r.coins)}** and ${r.xp} XP.`, levelUpText(r.levelUp)].filter(Boolean).join('\n') };
        }
        case 'bonus': {
          const r = await claimBonus(ctx.owner, scope);
          return { path: here, note: `${icon('success')} You got a **${itemName(r.item!)}**. Open it from your inventory.` };
        }
        case 'reroll': {
          if (!interaction.isStringSelectMenu()) return { path: here };
          const q = await rerollQuest(ctx.owner, scope, Number(interaction.values[0]));
          return { path: here, note: `${icon('success')} New quest: **${questLabel(q)}**.` };
        }
        case 'tzset': {
          // "What time is it for you right now?": the tapped offset; remind at 6 PM their time
          const offset = Number(args[0]);
          if (!Number.isInteger(offset) || offset < -600 || offset > 840) return { path: here };
          await apply(ctx.owner, { set: { 'settings.tzOffset': offset, 'settings.dmReminders': true, 'settings.remindHour': utcHourForLocal(DAILY_LOCAL_HOUR, offset) } }, { source: 'settings' });
          noteUse('remind.daily.on', { userId: ctx.owner });
          return { path: here, note: `${icon('success')} Got it. If your daily isn't claimed by 6 PM your time, I'll DM you (DMs must be open). Turn it off here any time.` };
        }
        case 'remind': {
          const on = !ctx.profile.settings?.dmReminders;
          // First time: ask what time it is for them, instead of a time zone menu
          if (on && (ctx.profile.settings?.tzOffset === null || ctx.profile.settings?.tzOffset === undefined)) return { path: `${here}.tz.${guessOffset(interaction.locale)}` };
          await apply(ctx.owner, { set: { 'settings.dmReminders': on } }, { source: 'settings' });
          return { path: here, note: on ? `${icon('success')} I'll DM you when your daily or weekly is ready and you haven't claimed it. Make sure your DMs are open.` : 'Reminders off.' };
        }
      }
    } catch (err) {
      if (err instanceof UserError) return { path: here, note: `${icon('error')} ${err.message}` };
      throw err;
    }
    return { path: here };
  },
};

/** Local time now at a UTC offset (minutes), like "6:40 PM". */
function localNow(offset: number, now = Date.now()): string {
  const d = new Date(now + offset * 60_000);
  const h = d.getUTCHours();
  return `${h % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

/**
 * "What time is it for you right now?": six nearby times (around a guess from the Discord language),
 * or all 24 with "Other time". Tapping one works out the time zone.
 */
function timeView(ctx: ScreenCtx, scope: QuestScope, arg: string): Payload {
  const here = `quests.${scope}`;
  const all = arg === 'all';
  const guess = Math.round((Number(arg) || 0) / 60) * 60;
  const offsets = all
    ? Array.from({ length: 24 }, (_, i) => (i - 10) * 60).sort((a, b) => localSort(a) - localSort(b))
    : [-2, -1, 0, 1, 2, 3].map((k) => guess + k * 60).filter((o) => o >= -600 && o <= 840);
  const buttons = offsets.map((o) => btn(ids.act(ctx.owner, ctx.origin, here, 'tzset', o), localNow(o), NAV));
  const rows = [];
  for (let i = 0; i < buttons.length; i += 5) rows.push(row(...buttons.slice(i, i + 5)));
  const nav = [back(ctx, here), ...(all ? [] : [btn(ids.nav(ctx.owner, ctx.origin, `${here}.tz.all`), 'Other time', NAV)])];
  if (all) rows[rows.length - 1]!.components.length < 5 ? rows[rows.length - 1]!.addComponents(...nav) : rows.push(row(...nav));
  else rows.push(row(...nav));
  return {
    embeds: [embed('economy').setTitle(`${titleIcon('reminder')} Daily reminder`).setDescription([
      '**What time is it for you right now?**',
      `I'll DM you at 6 PM your time if your daily isn't claimed. That's the only reminder that repeats; at most 3 reminder DMs a day in total.`,
    ].join('\n'))],
    components: rows.slice(0, 5),
  };
}

const localSort = (offset: number): number => {
  const d = new Date(Date.now() + offset * 60_000);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
};
