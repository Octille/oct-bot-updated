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

/* ── Garden and pet reminders (docs/ECONOMY-REWORK.md 3; phase 2 step 4) ─────────────────────────── */

/** Shared by every reminder DM: at most 3 a day, 2 h apart, none 23:00–08:00 local, none after 14 days away. */
export const reminderLimits = { perDay: 3, gapMs: 2 * 3_600_000, quietFrom: 23, quietTo: 8, inactiveDays: 14 } as const;

export interface CapState { reminders?: { sentDay?: number | null; sentCount?: number | null; lastAt?: Date | null } | null; settings?: { tzOffset?: number | null } | null; lastActiveAt?: Date | null }

/** Why a reminder can't go out now (null if it can). Quiet hours need the player's time zone. */
export function reminderBlock(u: CapState, now = new Date()): string | null {
  const today = dayNumber(now);
  const r = u.reminders;
  if (r?.sentDay === today && (r.sentCount ?? 0) >= reminderLimits.perDay) return 'cap';
  if (r?.lastAt && now.getTime() - new Date(r.lastAt).getTime() < reminderLimits.gapMs) return 'gap';
  if (u.lastActiveAt && now.getTime() - new Date(u.lastActiveAt).getTime() > reminderLimits.inactiveDays * DAY) return 'inactive';
  const tz = u.settings?.tzOffset;
  if (tz === null || tz === undefined) return 'no time zone';
  const local = new Date(now.getTime() + tz * 60_000).getUTCHours();
  if (local >= reminderLimits.quietFrom || local < reminderLimits.quietTo) return 'quiet';
  return null;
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

export interface DueTimerReminder { userId: string; kind: 'garden' | 'pet'; crops?: string[]; petName?: string }

/**
 * Garden ("crops ready") and pet ("back from the expedition") reminders that are due and allowed now.
 * Each is claimed with one conditional update before sending, so it can't go out twice.
 */
export async function claimDueTimerReminders(now = new Date()): Promise<DueTimerReminder[]> {
  const due: DueTimerReminder[] = [];
  const garden = User.find({ 'settings.remindGarden': true, 'garden.slots.readyAt': { $lte: now } },
    { garden: 1, reminders: 1, settings: 1, lastActiveAt: 1 }, { lean: true }).cursor();
  for await (const u of garden) {
    const slots = ((u.garden?.slots ?? []) as { crop?: string | null; readyAt?: Date | null }[]).filter((x) => x?.crop && x.readyAt && new Date(x.readyAt).getTime() <= now.getTime());
    const latest = Math.max(...slots.map((x) => new Date(x.readyAt!).getTime()));
    const seen = u.reminders?.gardenAt ? new Date(u.reminders.gardenAt).getTime() : 0;
    if (!slots.length || latest <= seen || reminderBlock(u as CapState, now)) continue;
    const res = await User.updateOne({ _id: u._id, 'reminders.gardenAt': u.reminders?.gardenAt ?? null, 'reminders.lastAt': u.reminders?.lastAt ?? null },
      { $set: { ...sentUpdate(u as CapState, now), 'reminders.gardenAt': new Date(latest) } });
    if (res.modifiedCount) due.push({ userId: String(u._id), kind: 'garden', crops: slots.map((x) => x.crop!) });
  }
  const pets = User.find({ 'settings.remindPet': true, 'expedition.endsAt': { $lte: now }, 'expedition.reminded': { $ne: true } },
    { pet: 1, expedition: 1, reminders: 1, settings: 1, lastActiveAt: 1 }, { lean: true }).cursor();
  for await (const u of pets) {
    if (reminderBlock(u as CapState, now)) continue;
    const res = await User.updateOne({ _id: u._id, 'expedition.reminded': { $ne: true }, 'reminders.lastAt': u.reminders?.lastAt ?? null },
      { $set: { ...sentUpdate(u as CapState, now), 'expedition.reminded': true } });
    if (res.modifiedCount) due.push({ userId: String(u._id), kind: 'pet', petName: u.pet?.name ?? 'Your pet' });
  }
  return due;
}

export async function setTimerReminder(userId: string, kind: 'garden' | 'pet', on: boolean): Promise<void> {
  await User.updateOne({ _id: userId }, { $set: { [kind === 'garden' ? 'settings.remindGarden' : 'settings.remindPet']: on } });
}
