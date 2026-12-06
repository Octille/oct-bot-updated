/**
 * Expected-value model of the economy, computed from src/content.
 * Used by scripts/balance-report.ts (BALANCE.md) and by tests that enforce the balance targets.
 */
import { beg, cooldowns, moreCooldowns, search } from '../content/earning';
import { crimes, crimeUnlockLevel } from '../content/crime';
import { expectedHuntValue } from './hunting';
import { expectedDigValue } from './digging';
import { expectedCrimeValue } from './crime';
import { getJob, performance, rankFor } from '../content/jobs';
import { findTool, repairCost } from '../content/tools';
import { getItem, searchItemWeights } from '../content/items';
import { gems } from '../content/mining';
import { accountXp, totalXpForLevel } from '../content/levels';
import { expectedCatchValue } from './fishing';
import { expectedGemChance, expectedMineCoins, gemPool } from './mining';
import { areaOf } from './skills';
import { tunnels } from '../content/mining';
import { expectedMaterialValue } from './materials';
import { GATHER_PAY } from '../content/materials';
import { PERFECT_BONUS } from './jobs';

/** How a typical player performs. */
export const assumptions = {
  minigameWin: 0.85,
  perfectShare: 0.3,
  fishCatch: 0.8,
  /** Share of hunts where the right bush is hit in time. */
  huntHit: 0.75,
};

export interface Scenario {
  name: string;
  level: number;
  job: string;
  shifts: number;
  pickaxe: string | null;
  rod: string;
  weapon: string | null;
  shovel: string | null;
  /** The area tier players at this stage typically reach (content/skills.ts); 1 if left out. */
  area?: number;
}

export const scenarios: Scenario[] = [
  { name: 'New player (first hour)', level: 0, job: 'barista', shifts: 0, pickaxe: null, rod: 'rod_old', weapon: null, shovel: null },
  { name: 'Early (level 5, day ~2)', level: 5, job: 'coder', shifts: 10, pickaxe: 'pick_iron', rod: 'rod_carbon', weapon: 'weapon_bow', shovel: 'shovel_spade', area: 2 },
  { name: 'Mid (level 15, week ~3)', level: 15, job: 'chef', shifts: 40, pickaxe: 'pick_drill', rod: 'rod_pro', weapon: 'weapon_rifle', shovel: 'shovel_auger', area: 3 },
  { name: 'Late (level 35+)', level: 35, job: 'ceo', shifts: 150, pickaxe: 'pick_excavator', rod: 'rod_legend', weapon: 'weapon_harpoon', shovel: 'shovel_treasure', area: 5 },
];

const perHour = (cooldownSeconds: number) => 3600 / cooldownSeconds;
const avg = (range: readonly number[]) => ((range[0] ?? 0) + (range[1] ?? 0)) / 2;

export interface HourlyBreakdown {
  work: number;
  mine: number;
  fish: number;
  beg: number;
  search: number;
  hunt: number;
  dig: number;
  crime: number;
  /** Gross income before tool wear. */
  gross: number;
  wear: number;
  net: number;
  xp: number;
}

function workPerShift(jobId: string, shifts: number): number {
  const job = getJob(jobId);
  const winPerf = (performance.slowest + performance.fastest) / 2;
  const perfectBoost = 1 + (PERFECT_BONUS - 1) * (assumptions.perfectShare / assumptions.minigameWin);
  const perf = assumptions.minigameWin * winPerf * perfectBoost + (1 - assumptions.minigameWin) * performance.fail;
  return job.basePay * rankFor(shifts).mult * perf;
}

function gemValuePerMine(area = 1, luck = 0): number {
  const pool = gemPool(area, luck);
  const totalWeight = pool.reduce((s, g) => s + g.weight, 0);
  const avgGem = pool.reduce((s, g) => s + (g.weight / totalWeight) * (getItem(g.itemId)?.sellPrice ?? 0), 0);
  return expectedGemChance() * avgGem;
}

/** Durability per /mine: 1, plus extra on cave-ins (≈5% on average). */
const MINE_WEAR_PER_USE = 1.2;

export function begPerUse(): number {
  return (1 - beg.nothingChance) * ((1 - beg.jackpotChance) * avg(beg.normal) + beg.jackpotChance * avg(beg.jackpot));
}

export function searchPerUse(): number {
  const totalWeight = Object.values(searchItemWeights).reduce((a, b) => a + b, 0);
  const itemValue = Object.entries(searchItemWeights).reduce((s, [id, w]) => s + (w / totalWeight) * (getItem(id)?.sellPrice ?? 0), 0);
  return search.coinsChance * avg(search.coins) + search.itemChance * itemValue - search.mishapChance * avg(search.mishapLoss);
}

/**
 * Gross and net income per active hour for a stage. Players use the area their stage typically reaches
 * (`s.area`; areas add rarity luck and tool wear, never coin multipliers). `noAreas` gives the numbers
 * from before areas, for the income guard test.
 */
export function hourly(s: Scenario, opts: { noAreas?: boolean } = {}): HourlyBreakdown {
  const pickaxe = findTool('pickaxe', s.pickaxe);
  const rod = findTool('rod', s.rod)!;
  const tier = opts.noAreas ? 1 : s.area ?? 1;
  const areaLuck = (skill: 'fish' | 'mine' | 'hunt' | 'dig') => areaOf(skill, tier).luck;
  const areaWearMult = (skill: 'fish' | 'mine' | 'hunt' | 'dig') => areaOf(skill, tier).wear;

  const work = workPerShift(s.job, s.shifts) * perHour(cooldowns.work);
  // Gathering pays GATHER_PAY (94% since adventures) of the coins, plus crafting materials at their sell price (content/materials.ts)
  const mat = expectedMaterialValue(tier);
  const caveInShare = tunnels.reduce((s2, t) => s2 + t.caveIn, 0) / tunnels.length;
  const mine = (expectedMineCoins((pickaxe?.mult ?? 1) * GATHER_PAY) + gemValuePerMine(tier, areaLuck('mine')) + mat * (1 - caveInShare)) * perHour(cooldowns.mine);
  const fish = (expectedCatchValue((rod.luck ?? 0) + areaLuck('fish'), (rod.valueMult ?? 1) * GATHER_PAY) + mat) * assumptions.fishCatch * perHour(cooldowns.fish);
  const begH = begPerUse() * perHour(cooldowns.beg);
  const searchH = searchPerUse() * perHour(cooldowns.search);

  const weapon = findTool('weapon', s.weapon);
  const shovel = findTool('shovel', s.shovel);
  const hunt = weapon ? (expectedHuntValue((weapon.luck ?? 0) + areaLuck('hunt'), (weapon.valueMult ?? 1) * GATHER_PAY) + mat) * assumptions.huntHit * perHour(moreCooldowns.hunt) : 0;
  const dig = shovel ? (expectedDigValue(shovel.digs ?? 2, (shovel.luck ?? 0) + areaLuck('dig'), (shovel.valueMult ?? 1) * GATHER_PAY) + mat) * perHour(moreCooldowns.dig) : 0;
  const crime = s.level >= crimeUnlockLevel
    ? (crimes.reduce((sum, c) => sum + expectedCrimeValue(c), 0) / crimes.length) * perHour(moreCooldowns.crime)
    : 0;

  const wearOf = (tool: ReturnType<typeof findTool>, usesPerHour: number, perUse = 1) =>
    tool ? (repairCost(tool, 0) / tool.durability) * perUse * usesPerHour : 0;
  const wear = wearOf(pickaxe, perHour(cooldowns.mine), MINE_WEAR_PER_USE * areaWearMult('mine')) + wearOf(rod, perHour(cooldowns.fish), areaWearMult('fish'))
    + wearOf(weapon, perHour(moreCooldowns.hunt), areaWearMult('hunt')) + wearOf(shovel, perHour(moreCooldowns.dig), areaWearMult('dig'));

  const gross = work + mine + fish + begH + searchH + hunt + dig + crime;
  const xp = avg(accountXp.work) * perHour(cooldowns.work) + avg(accountXp.mine) * perHour(cooldowns.mine)
    + avg(accountXp.fish) * perHour(cooldowns.fish) * assumptions.fishCatch
    + avg(accountXp.beg) * perHour(cooldowns.beg) + avg(accountXp.search) * perHour(cooldowns.search);
  const xpAll = xp
    + (weapon ? avg(accountXp.hunt) * perHour(moreCooldowns.hunt) * assumptions.huntHit : 0)
    + (shovel ? avg(accountXp.dig) * perHour(moreCooldowns.dig) : 0)
    + (s.level >= crimeUnlockLevel ? avg(accountXp.crime) * perHour(moreCooldowns.crime) : 0);
  return { work, mine, fish, beg: begH, search: searchH, hunt, dig, crime, gross, wear, net: gross - wear, xp: xpAll };
}

/**
 * Active hours to reach a level. Each stretch of levels uses the XP rate of the stage the player
 * is in at that point (more loops unlock as you level).
 */
export function hoursToLevel(level: number): number {
  let hours = 0;
  for (let i = 0; i < scenarios.length; i++) {
    const from = scenarios[i]!.level;
    const to = Math.min(level, scenarios[i + 1]?.level ?? Infinity);
    if (to <= from) break;
    hours += (totalXpForLevel(to) - totalXpForLevel(from)) / hourly(scenarios[i]!).xp;
  }
  return hours;
}
