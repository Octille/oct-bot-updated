import mongoose from 'mongoose';
import { SEED_CAP_LEVEL, SKILLS, skillXp, totalXpForSkillLevel, type SkillId } from '../content/skills';
import { skillLevel } from '../game/skills';
import { logError, logInfo } from '../lib/logger';
import { User } from '../models/User';

/**
 * Starting skill levels (docs/ECONOMY-REWORK.md 10): each past action counts as one action now
 * (fish caught, times mined, hunts, digs × that skill's XP per action), capped at level 25 so veterans
 * start ahead but still have the top half to earn. Only ever raises XP ($max).
 */
const STAT: Record<SkillId, string> = { fish: 'fishCaught', mine: 'mined', hunt: 'hunted', dig: 'digs' };
const CAP_XP = totalXpForSkillLevel(SEED_CAP_LEVEL);

export function seedXp(stats: Record<string, number | undefined> | undefined, skill: SkillId): number {
  return Math.min(CAP_XP, Math.max(0, stats?.[STAT[skill]] ?? 0) * skillXp.base[skill]);
}

export interface SkillsSeedReport {
  profiles: number;
  seeded: number;
  /** Per skill: players at each starting level band. */
  levels: Record<SkillId, Record<string, number>>;
}

const BANDS: [string, number, number][] = [['1', 1, 1], ['2–9', 2, 9], ['10–19', 10, 19], ['20–24', 20, 24], ['25 (cap)', 25, 25]];

export async function computeSkillsSeed(): Promise<{ report: SkillsSeedReport; writes: { _id: string; xp: Record<SkillId, number> }[] }> {
  const levels = Object.fromEntries(SKILLS.map((k) => [k, Object.fromEntries(BANDS.map(([b]) => [b, 0]))])) as SkillsSeedReport['levels'];
  const writes: { _id: string; xp: Record<SkillId, number> }[] = [];
  let profiles = 0;
  const cursor = User.find({}, { stats: 1, skills: 1 }).lean<{ _id: string; stats?: Record<string, number>; skills?: Partial<Record<SkillId, number>> }[]>().cursor();
  for await (const u of cursor) {
    profiles++;
    const xp = Object.fromEntries(SKILLS.map((k) => [k, Math.max(u.skills?.[k] ?? 0, seedXp(u.stats, k))])) as Record<SkillId, number>;
    if (SKILLS.some((k) => xp[k] > (u.skills?.[k] ?? 0))) writes.push({ _id: u._id, xp });
    for (const k of SKILLS) {
      const lvl = skillLevel(xp[k]);
      const band = BANDS.find(([, lo, hi]) => lvl >= lo && lvl <= hi)?.[0] ?? '25 (cap)';
      levels[k][band] = (levels[k][band] ?? 0) + 1;
    }
  }
  return { report: { profiles, seeded: writes.length, levels }, writes };
}

/** Runs once (marker `skills-seed-v1` in `jobs`), at startup before login. */
export async function seedSkills(): Promise<void> {
  const jobs = mongoose.connection.db!.collection<{ _id: string; at: Date }>('jobs');
  try {
    await jobs.insertOne({ _id: 'skills-seed-v1', at: new Date() });
  } catch {
    return; // done before
  }
  try {
    const { report, writes } = await computeSkillsSeed();
    for (let i = 0; i < writes.length; i += 500) {
      await User.bulkWrite(writes.slice(i, i + 500).map((w) => ({
        updateOne: { filter: { _id: w._id }, update: { $max: Object.fromEntries(SKILLS.map((k) => [`skills.${k}`, w.xp[k]])) } },
      })));
    }
    logInfo('skills', `starting skill levels seeded for ${report.seeded} of ${report.profiles} profiles`);
  } catch (err) {
    logError('skills seed', err);
  }
}
