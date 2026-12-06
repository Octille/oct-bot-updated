import { User } from '../../models/User';
import { embed } from '../../lib/embeds';
import { icon, titleIcon } from '../../lib/icons';
import { reminderLimits, setReminders, setTimerReminder } from '../../services/reminders';
import { noteUse } from '../../services/commandStats';
import { back, btn, ids, MAIN, NAV, row, select, type Payload, type ScreenCtx } from '../kit';
import type { ScreenModule } from './types';

/**
 * /remind (docs/ECONOMY-REWORK.md 3): opt-in DMs per type, and the time zone for quiet hours.
 * Every DM has its own Off button too. Nothing is sent to anyone who didn't turn it on.
 */
const ZONES: [number, string][] = [
  [-600, 'UTC−10 (Hawaii)'], [-540, 'UTC−9 (Alaska)'], [-480, 'UTC−8 (US Pacific)'], [-420, 'UTC−7 (US Mountain)'], [-360, 'UTC−6 (US Central)'],
  [-300, 'UTC−5 (US Eastern)'], [-240, 'UTC−4 (Atlantic)'], [-180, 'UTC−3 (Brazil, Argentina)'], [-120, 'UTC−2'], [-60, 'UTC−1 (Azores)'],
  [0, 'UTC (UK, Portugal)'], [60, 'UTC+1 (Central Europe)'], [120, 'UTC+2 (Eastern Europe)'], [180, 'UTC+3 (Turkey, Moscow)'], [240, 'UTC+4 (Gulf)'],
  [300, 'UTC+5 (Pakistan)'], [330, 'UTC+5:30 (India)'], [360, 'UTC+6 (Bangladesh)'], [420, 'UTC+7 (Thailand, Vietnam)'], [480, 'UTC+8 (China, Singapore, Philippines)'],
  [540, 'UTC+9 (Japan, Korea)'], [570, 'UTC+9:30 (Central Australia)'], [600, 'UTC+10 (Eastern Australia)'], [720, 'UTC+12 (New Zealand)'], [780, 'UTC+13 (NZ summer)'],
];

function view(ctx: ScreenCtx): Payload {
  const s: { dmReminders?: boolean | null; remindGarden?: boolean | null; remindPet?: boolean | null; tzOffset?: number | null } = ctx.profile.settings ?? {};
  const tz = s.tzOffset;
  const zone = ZONES.find(([m]) => m === tz)?.[1] ?? null;
  const on = (b: boolean | null | undefined) => (b ? `${icon('success')} on` : 'off');
  const e = embed('utility').setTitle(`${titleIcon('reminder')} Reminders`).setDescription([
    ctx.note, ctx.note ? '' : null,
    `**Daily and weekly ready:** ${on(s.dmReminders)}`,
    `**Garden crops ready:** ${on(s.remindGarden)}`,
    `**Pet back from an expedition:** ${on(s.remindPet)}`,
    '',
    `**Your time zone:** ${zone ?? 'not set (needed for garden and pet reminders)'}`,
    '',
    `-# At most ${reminderLimits.perDay} reminders a day in total, at least 2 hours apart, never between ${reminderLimits.quietFrom}:00 and 0${reminderLimits.quietTo}:00 your time (they wait until morning). They pause after ${reminderLimits.inactiveDays} days without playing. Every DM has an Off button.`,
  ].filter((l) => l !== null).join('\n'));
  return {
    embeds: [e],
    components: [
      // Three menus by region (menus hold at most 10)
      ...([['Americas', -600, -60], ['Europe, Africa, Middle East', 0, 300], ['Asia and Oceania', 330, 780]] as const).map(([region, lo, hi]) =>
        select(ids.act(ctx.owner, ctx.origin, 'remind', 'tz', region.slice(0, 2)), zone && tz! >= lo && tz! <= hi ? `Time zone: ${zone}` : `${region}…`,
          ZONES.filter(([m]) => m >= lo && m <= hi).map(([m, label]) => ({ label, value: String(m), default: m === tz })))),
      row(
        back(ctx, null),
        btn(ids.act(ctx.owner, ctx.origin, 'remind', 'daily'), `Daily: ${s.dmReminders ? 'on' : 'off'}`, s.dmReminders ? MAIN : NAV),
        btn(ids.act(ctx.owner, ctx.origin, 'remind', 'garden'), `Garden: ${s.remindGarden ? 'on' : 'off'}`, s.remindGarden ? MAIN : NAV, { disabled: tz === null || tz === undefined }),
        btn(ids.act(ctx.owner, ctx.origin, 'remind', 'pet'), `Pet: ${s.remindPet ? 'on' : 'off'}`, s.remindPet ? MAIN : NAV, { disabled: tz === null || tz === undefined }),
      ),
    ],
  };
}

export const remindScreen: ScreenModule = {
  render(_path, ctx) {
    return view(ctx);
  },
  async act(_path, action, _args, interaction, ctx) {
    const s: { dmReminders?: boolean | null; remindGarden?: boolean | null; remindPet?: boolean | null; tzOffset?: number | null } = ctx.profile.settings ?? {};
    switch (action) {
      case 'tz': {
        if (!interaction.isStringSelectMenu()) break;
        const minutes = Number(interaction.values[0]);
        if (!ZONES.some(([m]) => m === minutes)) break;
        await User.updateOne({ _id: ctx.owner }, { $set: { 'settings.tzOffset': minutes } });
        return { path: 'remind', note: `${icon('success')} Time zone saved.` };
      }
      case 'daily':
        await setReminders(ctx.owner, !s.dmReminders);
        if (s.dmReminders) noteUse('remind.off.daily', { userId: ctx.owner });
        break;
      case 'garden':
      case 'pet': {
        const cur = action === 'garden' ? s.remindGarden : s.remindPet;
        await setTimerReminder(ctx.owner, action, !cur);
        if (cur) noteUse(`remind.off.${action}`, { userId: ctx.owner });
        break;
      }
    }
    return { path: 'remind' };
  },
};
