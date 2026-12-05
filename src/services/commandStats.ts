import { Schema, model } from 'mongoose';
import { dayNumber } from '../game/streaks';
import { logError } from '../lib/logger';

/**
 * Uses per name per UTC day: commands (`tts say`), buttons (`button:shop`) and events (`music.track`,
 * `tts.clip`, `server.join`, `server.leave`; `_all` = every command and button). Counts only: how many uses,
 * and how many different players and servers, never who.
 */
const commandUseSchema = new Schema(
  {
    day: { type: Number, required: true },
    command: { type: String, required: true },
    uses: { type: Number, default: 0 },
    /** Different players and servers that day (counted in memory, so a restart can undercount them). */
    players: { type: Number, default: 0 },
    servers: { type: Number, default: 0 },
  },
  { collection: 'command_uses', versionKey: false },
);
commandUseSchema.index({ day: 1, command: 1 }, { unique: true });
export const CommandUse = model('CommandUse', commandUseSchema);

/** Today's distinct players and servers per name, in memory only (yesterday's are dropped). */
const distinct = new Map<string, { players: Set<string>; servers: Set<string> }>();
let distinctDay = -1;

/**
 * Counts one use of `name` (fire and forget: a failed count never affects the command). `who` adds to the
 * day's distinct players and servers; only the numbers are saved.
 */
export function noteUse(name: string, who: { userId?: string | null; guildId?: string | null } = {}, now = new Date()): void {
  const day = dayNumber(now);
  if (day !== distinctDay) {
    distinct.clear();
    distinctDay = day;
  }
  let d = distinct.get(name);
  if (!d) distinct.set(name, (d = { players: new Set(), servers: new Set() }));
  if (who.userId) d.players.add(who.userId);
  if (who.guildId) d.servers.add(who.guildId);
  CommandUse.updateOne({ day, command: name }, { $inc: { uses: 1 }, $max: { players: d.players.size, servers: d.servers.size } }, { upsert: true })
    .catch((err) => logError('command stats', err));
}

/** Counts one use of a command, without who. */
export function noteCommandUse(command: string, now = new Date()): void {
  noteUse(command, {}, now);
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
  return (await usageRows(days, now)).filter((r) => isCommandName(r.command));
}

/** A command ("tts say"), not a lookup, button, event ("music.track") or the `_all` total. */
export function isCommandName(name: string): boolean {
  return !name.startsWith(LOOKUP) && !name.startsWith('button:') && !name.startsWith('_') && !name.includes('.');
}

async function usageRows(days: number, now: Date): Promise<{ command: string; uses: number }[]> {
  const rows = await CommandUse.aggregate<{ _id: string; uses: number }>([
    { $match: { day: { $gt: dayNumber(now) - days } } },
    { $group: { _id: '$command', uses: { $sum: '$uses' } } },
    { $sort: { uses: -1, _id: 1 } },
  ]);
  return rows.map((r) => ({ command: r._id, uses: r.uses }));
}
