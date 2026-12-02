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

/** Uses per command over the last `days` days (today included), most used first. */
export async function commandUsage(days: number, now = new Date()): Promise<{ command: string; uses: number }[]> {
  const rows = await CommandUse.aggregate<{ _id: string; uses: number }>([
    { $match: { day: { $gt: dayNumber(now) - days } } },
    { $group: { _id: '$command', uses: { $sum: '$uses' } } },
    { $sort: { uses: -1, _id: 1 } },
  ]);
  return rows.map((r) => ({ command: r._id, uses: r.uses }));
}
