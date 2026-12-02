import { Schema, model } from 'mongoose';
import { dayNumber } from '../game/streaks';
import { logError } from '../lib/logger';

/** Uses per command per UTC day: the command name and a count, nothing about who ran it. */
const commandUseSchema = new Schema(
  {
    day: { type: Number, required: true },
    command: { type: String, required: true },
    uses: { type: Number, default: 0 },
  },
  { collection: 'command_uses', versionKey: false },
);
commandUseSchema.index({ day: 1, command: 1 }, { unique: true });
export const CommandUse = model('CommandUse', commandUseSchema);

/** Counts one use (fire and forget: a failed count never affects the command). */
export function noteCommandUse(command: string, now = new Date()): void {
  CommandUse.updateOne({ day: dayNumber(now), command }, { $inc: { uses: 1 } }, { upsert: true }).catch((err) => logError('command stats', err));
}

/** Song lookups are counted in the same collection under "lookup:<source>" (counts only, no searches). */
const LOOKUP = 'lookup:';
export type LookupOutcome = 'isrc' | 'ytmusic' | 'youtube' | 'soundcloud' | 'none';

/** One song lookup's outcome: where the original was found, or 'none' (closest versions offered). */
export function noteLookup(outcome: LookupOutcome, now = new Date()): void {
  noteCommandUse(`${LOOKUP}${outcome}`, now);
}

/** Song lookups over the last `days` days, by outcome. */
export async function lookupCounts(days: number, now = new Date()): Promise<Record<LookupOutcome, number>> {
  const counts: Record<LookupOutcome, number> = { isrc: 0, ytmusic: 0, youtube: 0, soundcloud: 0, none: 0 };
  for (const r of await usageRows(days, now)) if (r.command.startsWith(LOOKUP)) counts[r.command.slice(LOOKUP.length) as LookupOutcome] = r.uses;
  return counts;
}

/** Uses per command over the last `days` days (today included), most used first. */
export async function commandUsage(days: number, now = new Date()): Promise<{ command: string; uses: number }[]> {
  return (await usageRows(days, now)).filter((r) => !r.command.startsWith(LOOKUP));
}

async function usageRows(days: number, now: Date): Promise<{ command: string; uses: number }[]> {
  const rows = await CommandUse.aggregate<{ _id: string; uses: number }>([
    { $match: { day: { $gt: dayNumber(now) - days } } },
    { $group: { _id: '$command', uses: { $sum: '$uses' } } },
    { $sort: { uses: -1, _id: 1 } },
  ]);
  return rows.map((r) => ({ command: r._id, uses: r.uses }));
}
