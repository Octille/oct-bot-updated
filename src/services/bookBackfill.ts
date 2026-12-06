import mongoose from 'mongoose';
import { baseOfShiny, FIND_EXCLUDED_SOURCES, isBookItem } from '../content/collection';
import { pendingRewards } from '../game/collection';
import { logError, logInfo } from '../lib/logger';
import { Transaction } from '../models/Transaction';
import { User } from '../models/User';

/**
 * Collection book backfill (docs/ECONOMY-REWORK.md 10: nothing lost). Marks as found:
 *   - every fish in the fishdex,
 *   - every book item (or shiny) in the inventory now ("owning it = found it"),
 *   - every book item the player got themselves since launch (transactions; not gifts, trades or admin gives).
 * It pays nothing itself: due rewards pay out once, the next time the player plays (services/collection.ts).
 */
export interface BackfillReport {
  profiles: number;
  updated: number;
  qualifying: number;
  totalCoins: number;
  top: { userId: string; coins: number; sets: string[]; steps: string[] }[];
}

interface Row { _id: string; fishdex?: Record<string, { caught?: number }>; inventory?: Record<string, number>; book?: { found?: string[]; shiny?: string[]; sets?: string[]; steps?: string[] }; fishdexRewards?: number[] }

export async function computeBookBackfill(): Promise<{ report: BackfillReport; writes: { _id: string; found: string[]; shiny: string[] }[] }> {
  // Finds since launch, by player
  const logged = new Map<string, Set<string>>();
  const rows = await Transaction.aggregate<{ _id: string; items: string[] }>([
    { $match: { kind: 'item', delta: { $gt: 0 }, transfer: { $ne: true }, source: { $nin: [...FIND_EXCLUDED_SOURCES] } } },
    { $group: { _id: '$userId', items: { $addToSet: '$itemId' } } },
  ]).allowDiskUse(true);
  for (const r of rows) logged.set(r._id, new Set(r.items));

  const writes: { _id: string; found: string[]; shiny: string[] }[] = [];
  const payouts: BackfillReport['top'] = [];
  let profiles = 0;
  const cursor = User.find({}, { fishdex: 1, inventory: 1, book: 1, fishdexRewards: 1 }).lean<Row[]>().cursor();
  for await (const u of cursor) {
    profiles++;
    const found = new Set(u.book?.found ?? []);
    const shiny = new Set(u.book?.shiny ?? []);
    const before = found.size + shiny.size;
    const add = (id: string) => {
      const base = baseOfShiny(id);
      if (base) {
        found.add(base);
        shiny.add(base);
      } else if (isBookItem(id)) found.add(id);
    };
    for (const [id, f] of Object.entries(u.fishdex ?? {})) if ((f?.caught ?? 0) > 0) add(id);
    for (const [id, q] of Object.entries(u.inventory ?? {})) if (q > 0) add(id);
    for (const id of logged.get(u._id) ?? []) add(id);
    if (found.size + shiny.size === before) continue;
    writes.push({ _id: u._id, found: [...found], shiny: [...shiny] });
    const due = pendingRewards({ book: { ...u.book, found: [...found], shiny: [...shiny] }, fishdexRewards: u.fishdexRewards ?? [] });
    if (due.coins > 0 || due.sets.length) payouts.push({ userId: u._id, coins: due.coins, sets: due.sets.map((s) => s.id), steps: [...due.steps.map((s) => s.key), ...due.fishSteps.map((s) => `fish:${s.percent}`)] });
  }
  payouts.sort((a, b) => b.coins - a.coins);
  return {
    report: { profiles, updated: writes.length, qualifying: payouts.length, totalCoins: payouts.reduce((a, p) => a + p.coins, 0), top: payouts.slice(0, 5) },
    writes,
  };
}

/** Runs once (marker `book-backfill-v1` in `jobs`), at startup before login. */
export async function backfillBook(): Promise<void> {
  const jobs = mongoose.connection.db!.collection<{ _id: string; at: Date }>('jobs');
  try {
    await jobs.insertOne({ _id: 'book-backfill-v1', at: new Date() });
  } catch {
    return; // done before
  }
  try {
    const { report, writes } = await computeBookBackfill();
    for (let i = 0; i < writes.length; i += 500) {
      await User.bulkWrite(writes.slice(i, i + 500).map((w) => ({
        updateOne: { filter: { _id: w._id }, update: { $addToSet: { 'book.found': { $each: w.found }, 'book.shiny': { $each: w.shiny } } } },
      })));
    }
    logInfo('collection', `book backfilled for ${report.updated} of ${report.profiles} profiles; ${report.qualifying} have rewards due (₪${report.totalCoins.toLocaleString('en-US')})`);
  } catch (err) {
    logError('book backfill', err);
  }
}
