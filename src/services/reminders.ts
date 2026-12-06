import { reminderRules } from '../content/quests';
import { dayNumber } from '../game/streaks';
import { User } from '../models/User';
import { weekNumber } from './quests';

const DAY = 86_400_000;

export interface DueReminder {
  userId: string;
  kind: 'daily' | 'weekly';
  streak: number;
}

/** The UTC hour to remind at: the hour they picked, else the hour they usually claim their daily. */
export function remindHour(chosen: number | null | undefined, lastDaily: Date | null | undefined): number {
  if (chosen !== null && chosen !== undefined) return chosen;
  return lastDaily ? new Date(lastDaily).getUTCHours() : reminderRules.defaultHour;
}

/**
 * Finds players to remind and marks each reminder as sent first (one conditional update), so a
 * reminder can't go out twice even if two runs overlap. Walks every opted-in player with a cursor
 * (no batch cap, so players whose hour hasn't come can't crowd out the rest).
 *
 * "Not yet reminded" is `{ $not: { $gte: period } }`, which also matches profiles that have no
 * `reminders` field at all (anyone created before reminders existed).
 */
export async function claimDueReminders(now = new Date()): Promise<DueReminder[]> {
  const today = dayNumber(now);
  const week = weekNumber(now);
  const startOfToday = new Date(today * DAY);
  const due: DueReminder[] = [];

  const daily = User.find({
    'settings.dmReminders': true,
    'reminders.dailyDay': { $not: { $gte: today } },
    'streak.lastDaily': { $not: { $gte: startOfToday } },
  }, { streak: 1, 'settings.remindHour': 1 }, { lean: true }).cursor();
  for await (const u of daily) {
    if (now.getUTCHours() < remindHour(u.settings?.remindHour, u.streak?.lastDaily)) continue;
    const res = await User.updateOne({ _id: u._id, 'reminders.dailyDay': { $not: { $gte: today } } }, { $set: { 'reminders.dailyDay': today } });
    if (res.modifiedCount) due.push({ userId: String(u._id), kind: 'daily', streak: u.streak?.count ?? 0 });
  }

  const weekly = User.find({
    'settings.dmReminders': true,
    'reminders.weeklyWeek': { $not: { $gte: week } },
    'streak.lastWeekly': { $not: { $gt: new Date(now.getTime() - 7 * DAY) } },
  }, { streak: 1, 'settings.remindHour': 1 }, { lean: true }).cursor();
  for await (const u of weekly) {
    if (now.getUTCHours() < remindHour(u.settings?.remindHour, u.streak?.lastDaily)) continue;
    const res = await User.updateOne({ _id: u._id, 'reminders.weeklyWeek': { $not: { $gte: week } } }, { $set: { 'reminders.weeklyWeek': week } });
    if (res.modifiedCount) due.push({ userId: String(u._id), kind: 'weekly', streak: 0 });
  }
  return due;
}

export async function setReminders(userId: string, on: boolean): Promise<void> {
  await User.updateOne({ _id: userId }, { $set: { 'settings.dmReminders': on } });
}

/* ── Pings and the daily reminder's local time (redesigned 2026-12-06) ─────────────────────────── */

/**
 * Pings: the player taps "Ping me when ready" (/garden) or "Ping me when back" (/pet) for that crop or
 * trip, so there's no setup and no quiet hours: they asked. All reminder DMs share a cap of 3 a day.
 */
export const reminderLimits = { perDay: 3 } as const;
/** The daily reminder comes at this local hour if the daily hasn't been claimed. */
export const DAILY_LOCAL_HOUR = 18;

export interface CapState { reminders?: { sentDay?: number | null; sentCount?: number | null } | null }

export function capReached(u: CapState, now = new Date()): boolean {
  return u.reminders?.sentDay === dayNumber(now) && (u.reminders.sentCount ?? 0) >= reminderLimits.perDay;
}

/** Counts a sent reminder against the shared cap (also called for daily/weekly reminders). */
export function sentUpdate(u: CapState, now = new Date()): Record<string, unknown> {
  const today = dayNumber(now);
  const count = u.reminders?.sentDay === today ? (u.reminders.sentCount ?? 0) + 1 : 1;
  return { 'reminders.sentDay': today, 'reminders.sentCount': count, 'reminders.lastAt': now };
}

export async function noteReminderSent(userId: string, now = new Date()): Promise<void> {
  const u = await User.findById(userId, { reminders: 1 }).lean();
  if (u) await User.updateOne({ _id: userId }, { $set: sentUpdate(u as CapState, now) });
}

export interface DuePing { userId: string; kind: 'garden' | 'pet'; crops?: string[]; petName?: string }

/** Pings that are due: pinged crops now ready, pinged pets now back. Claimed before sending, so each goes out once. */
export async function claimDuePings(now = new Date()): Promise<DuePing[]> {
  const due: DuePing[] = [];
  // Pinged crops now ready, in the garden beds and the tide pool
  const due1 = { $elemMatch: { ping: true, reminded: { $ne: true }, readyAt: { $lte: now } } };
  const garden = User.find({ $or: [{ 'garden.slots': due1 }, { 'garden.tide': due1 }] }, { garden: 1, reminders: 1 }, { lean: true }).cursor();
  type S = { crop?: string | null; readyAt?: Date | null; ping?: boolean; reminded?: boolean };
  const isDue = (x: S | null) => !!x?.crop && !!x.ping && !x.reminded && !!x.readyAt && new Date(x.readyAt).getTime() <= now.getTime();
  for await (const u of garden) {
    if (capReached(u as CapState, now)) continue;
    const land = (u.garden?.slots ?? []) as S[];
    const tide = (u.garden?.tide ?? []) as S[];
    const ready = [...land, ...tide].filter(isDue);
    if (!ready.length) continue;
    // Mark them pinged and bump the garden's version (services/garden.ts), in one conditional update
    const mark = (list: S[]) => list.map((x) => (isDue(x) ? { ...x, reminded: true } : x));
    const res = await User.updateOne({ _id: u._id, 'garden.v': u.garden?.v ?? { $in: [null, 0] } },
      { $set: { ...sentUpdate(u as CapState, now), 'garden.slots': mark(land), 'garden.tide': mark(tide), 'garden.v': (u.garden?.v ?? 0) + 1 } });
    if (res.modifiedCount) due.push({ userId: String(u._id), kind: 'garden', crops: ready.map((x) => x.crop!) });
  }
  const pets = User.find({ 'expedition.ping': true, 'expedition.reminded': { $ne: true }, 'expedition.endsAt': { $lte: now } },
    { pet: 1, reminders: 1 }, { lean: true }).cursor();
  for await (const u of pets) {
    if (capReached(u as CapState, now)) continue;
    const res = await User.updateOne({ _id: u._id, 'expedition.reminded': { $ne: true } }, { $set: { ...sentUpdate(u as CapState, now), 'expedition.reminded': true } });
    if (res.modifiedCount) due.push({ userId: String(u._id), kind: 'pet', petName: u.pet?.name ?? 'Your pet' });
  }
  return due;
}

/** Cancels a ping (the DM's Off button, or Cancel on /garden or /pet). */
export async function cancelPing(userId: string, kind: 'garden' | 'pet'): Promise<void> {
  if (kind === 'pet') {
    await User.updateOne({ _id: userId }, { $set: { 'expedition.ping': false } });
    return;
  }
  // One array at a time: an array-filter update fails if the array doesn't exist (no tide pool yet)
  for (const path of ['garden.slots', 'garden.tide']) {
    await User.updateOne({ _id: userId, [`${path}.ping`]: true }, { $set: { [`${path}.$[s].ping`]: false }, $inc: { 'garden.v': 1 } }, { arrayFilters: [{ 's.ping': true }] });
  }
}

/**
 * "What time is it for you right now?": the offset from UTC (whole hours) for a local time the player
 * tapped, given as minutes since midnight. Also sets the daily reminder for 6 PM their time.
 */
export function offsetFor(localMinutes: number, now = new Date()): number {
  const utc = now.getUTCHours() * 60 + now.getUTCMinutes();
  let diff = localMinutes - utc;
  // Offsets run from UTC−10 to UTC+14 (UTC−11/−12 are nearly uninhabited; +13 is New Zealand in summer)
  if (diff < -10 * 60) diff += 24 * 60;
  if (diff > 14 * 60) diff -= 24 * 60;
  return Math.round(diff / 60) * 60;
}

export const utcHourForLocal = (localHour: number, offsetMinutes: number): number => (((localHour * 60 - offsetMinutes) / 60) % 24 + 24) % 24;

/** A guess at someone's UTC offset (minutes) from their Discord language, to offer nearby times first. */
const LOCALE_OFFSET: Record<string, number> = {
  'en-US': -300, 'es-419': -300, 'pt-BR': -180, 'en-GB': 0, de: 60, fr: 60, es: 60, 'es-ES': 60, it: 60, nl: 60, pl: 60, 'sv-SE': 60, da: 60, no: 60, cs: 60, hu: 60, hr: 60,
  fi: 120, el: 120, ro: 120, bg: 120, uk: 120, lt: 120, ru: 180, tr: 180, hi: 330, th: 420, vi: 420, id: 420, 'zh-CN': 480, 'zh-TW': 480, ja: 540, ko: 540,
};
export const guessOffset = (locale: string | null | undefined): number => LOCALE_OFFSET[locale ?? ''] ?? LOCALE_OFFSET[(locale ?? '').split('-')[0]!] ?? 0;
