import { Transaction } from '../models/Transaction';
import { User } from '../models/User';
import { dayNumber } from '../game/streaks';
import { logError, logInfo } from '../lib/logger';
import mongoose from 'mongoose';
import { CommandUse, isCommandName } from './commandStats';

/**
 * The Reach report (`/eco reach`, docs/ECONOMY-REWORK.md 13.1): who uses OctBot and how often, from counts
 * (`command_uses`) and each profile's activity record. Nothing about who.
 */

/** OctBot 3.0 went live (players who first appear after it are new). */
export const RELAUNCH = new Date('2026-11-26T00:00:00Z');

export interface ReachReport {
  days: number;
  /** Per day (oldest first): uses of commands and buttons, distinct players and servers. */
  perDay: { day: number; uses: number; players: number; servers: number; songs: number; songServers: number; ttsClips: number }[];
  topCommands: { command: string; uses: number }[];
  joins: number;
  leaves: number;
  newPlayers: number;
  veteransBack: number;
  veterans: number;
  /** "Came back" = seen again at least N days after their first day (players old enough to tell). */
  returning: Record<'d1' | 'd7' | 'd30', { eligible: number; back: number }>;
  /** New players not seen for 3+ days: their last command or button, most common first. */
  stops: { command: string; players: number }[];
}

export async function reachReport(days: number, now = new Date()): Promise<ReachReport> {
  const today = dayNumber(now);
  const from = today - days + 1;
  const rows = await CommandUse.find({ day: { $gte: from } }).lean();
  const sum = (name: (n: string) => boolean, field: 'uses' | 'players' | 'servers', day?: number) =>
    rows.filter((r) => name(r.command) && (day === undefined || r.day === day)).reduce((a, r) => a + (r[field] ?? 0), 0);
  const perDay = [];
  for (let d = from; d <= today; d++) {
    const all = rows.find((r) => r.day === d && r.command === '_all');
    const songs = rows.find((r) => r.day === d && r.command === 'music.track');
    perDay.push({
      day: d,
      uses: all?.uses ?? sum(isCommandName, 'uses', d),
      players: all?.players ?? 0,
      servers: all?.servers ?? 0,
      songs: songs?.uses ?? 0,
      songServers: songs?.servers ?? 0,
      ttsClips: rows.find((r) => r.day === d && r.command === 'tts.clip')?.uses ?? 0,
    });
  }
  const byCommand = new Map<string, number>();
  for (const r of rows) if (isCommandName(r.command)) byCommand.set(r.command, (byCommand.get(r.command) ?? 0) + (r.uses ?? 0));
  const topCommands = [...byCommand].map(([command, uses]) => ({ command, uses })).sort((a, b) => b.uses - a.uses || a.command.localeCompare(b.command)).slice(0, 15);

  const since = new Date(from * 86_400_000);
  const relaunchDay = dayNumber(RELAUNCH);
  const [newPlayers, veteransBack, veterans] = await Promise.all([
    User.countDocuments({ migratedFromV2: { $ne: true }, createdAt: { $gte: since } }),
    User.countDocuments({ migratedFromV2: true, 'activity.lastSeenDay': { $gte: relaunchDay } }),
    User.countDocuments({ migratedFromV2: true }),
  ]);

  // Return rates over everyone first seen since the relaunch
  const seen = await User.find({ 'activity.firstSeenAt': { $gte: RELAUNCH } }, { 'activity.firstSeenAt': 1, 'activity.lastSeenDay': 1, migratedFromV2: 1 }).lean();
  const returning = { d1: { eligible: 0, back: 0 }, d7: { eligible: 0, back: 0 }, d30: { eligible: 0, back: 0 } };
  for (const p of seen) {
    const first = dayNumber(p.activity!.firstSeenAt!);
    for (const [k, n] of [['d1', 1], ['d7', 7], ['d30', 30]] as const) {
      if (first + n > today) continue;
      returning[k].eligible++;
      if ((p.activity?.lastSeenDay ?? first) >= first + n) returning[k].back++;
    }
  }

  // Where new players stop: last thing used by new players gone 3+ days
  const stopped = await User.aggregate<{ _id: string; players: number }>([
    { $match: { migratedFromV2: { $ne: true }, createdAt: { $gte: RELAUNCH }, 'activity.lastSeenDay': { $lte: today - 3 }, 'activity.lastCommand': { $ne: null } } },
    { $group: { _id: '$activity.lastCommand', players: { $sum: 1 } } },
    { $sort: { players: -1, _id: 1 } },
    { $limit: 8 },
  ]);

  return {
    days, perDay, topCommands,
    joins: sum((n) => n === 'server.join', 'uses'),
    leaves: sum((n) => n === 'server.leave', 'uses'),
    newPlayers, veteransBack, veterans, returning,
    stops: stopped.map((s) => ({ command: s._id, players: s.players })),
  };
}

/**
 * Once: fills the activity record of existing profiles from the coin log (the days each player did
 * something, their first and last), so return rates don't start from zero. Guarded by a marker document,
 * so it never runs twice. Runs before the bot logs in.
 */
export async function backfillActivity(): Promise<void> {
  const jobs = mongoose.connection.db!.collection<{ _id: string; at: Date }>('jobs');
  try {
    await jobs.insertOne({ _id: 'activity-backfill-v1', at: new Date() });
  } catch {
    return; // done before
  }
  try {
    const rows = await Transaction.aggregate<{ _id: string; days: number[]; first: Date }>([
      { $match: { source: { $not: /^migration\./ } } },
      { $group: { _id: '$userId', days: { $addToSet: { $floor: { $divide: [{ $toLong: '$at' }, 86_400_000] } } }, first: { $min: '$at' } } },
    ]).allowDiskUse(true);
    if (!rows.length) return;
    await User.bulkWrite(rows.map((r) => ({
      updateOne: {
        filter: { _id: r._id },
        update: [{ $set: {
          'activity.firstSeenAt': { $min: [{ $ifNull: ['$activity.firstSeenAt', r.first] }, r.first] },
          'activity.daysActive': { $max: [{ $ifNull: ['$activity.daysActive', 0] }, r.days.length] },
          'activity.lastSeenDay': { $max: [{ $ifNull: ['$activity.lastSeenDay', 0] }, Math.max(...r.days)] },
        } }],
      },
    })));
    logInfo('reach', `activity backfilled for ${rows.length} profiles`);
  } catch (err) {
    logError('activity backfill', err);
  }
}
