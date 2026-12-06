/**
 * Combined daily income for an engaged player (1.5 active hours a day), every source, by stage.
 * Used by scripts/income-report.ts and the balance tests. Assumptions are in BALANCE.md.
 */
import { hourly, scenarios } from './balance';
import { questRewards } from '../content/quests';
import { expectedCrateValue } from './crates';
import { getCrate } from '../content/crates';
import { dropRules, goalRules, raidRules, seasonRules } from '../content/events';
import { businessRules, businessTiers } from '../content/business';
import { pets, petRules } from '../content/pets';
import { voteCrate } from '../content/crates';
import { voteCoinMult, voteRules } from '../content/votes';
import { crops } from '../content/garden';
import { expeditionRules } from '../content/pets';
import { expectedGiantBonus, expectedHarvestProfit, expectedTideProfit } from './garden';
import { expectedExpeditionCoins } from '../services/expeditions';
import { adventureRules } from '../content/adventures';
import { expectedRunValue } from './adventure';
import type { SkillId } from '../content/skills';

export const crate = (id: string) => expectedCrateValue(getCrate(id)!);
export const HOURS = 1.5;
/** Pre-Phase-5 hourly totals (2a), the baseline. */
const BASE_2A = [15_300, 31_300, 68_900, 129_900];
const DROPS_PER_DAY = 3;
const RAID_FIGHTERS = 5;
const stageBiz = [null, 'stand', 'truck', 'factory'] as const;
const stagePetLevel = [0, 1, 5, 10];
/** Garden plots by stage (the garden opens at level 3; plots 3–6 bought along the way). */
const stagePlots = [0, 2, 4, 6];
/** Tide pool beds by stage (it opens at Fishing 10: mid and late game). */
const stageTide = [0, 0, 2, 2];
/** Come-back loops: checked twice a day (8 h crops harvested twice; two 8 h Normal expeditions). */
const CHECKS_PER_DAY = 2;
export const bizHours = [0, 16, 16, 24]; // collected twice a day; manager at late game

/**
 * Vote Crates a day for someone who votes every 12 hours: double on top.gg's 3 weekend days, plus a
 * server vote party crate once a week. Streak milestone crates are one-time per streak (first month).
 */
export const VOTE_CRATES_PER_DAY = 2 * (4 + 3 * voteRules.weekendMultiplier) / 7 + 1 / 7;
export const voteIncome = (level: number) => VOTE_CRATES_PER_DAY * expectedCrateValue(voteCrate, voteCoinMult(level));
/** One-time vote streak crates (7 and 30 days), spread over the first month. */
export const voteStreakFirstMonth = () => (crate('crate_rare') + crate('crate_epic')) / 30;

export const rows = () => scenarios.map((s, i) => {
  const activities = HOURS * hourly(s).net;
  const quests = 3 * questRewards.daily.coins(s.level) + crate(questRewards.daily.bonus(s.level))
    + (3 * questRewards.weekly.coins(s.level) + crate(questRewards.weekly.bonus(s.level))) / 7;
  const avgDrop = (1 - dropRules.crateChance) * (dropRules.coins[0] + dropRules.coins[1]) / 2 + dropRules.crateChance * crate('crate_common');
  const drops = DROPS_PER_DAY * avgDrop;
  const raidCrates = (crate(raidRules.reward.mvp) + 2 * crate(raidRules.reward.top3) + (RAID_FIGHTERS - 3) * crate(raidRules.reward.crate)) / RAID_FIGHTERS;
  const raid = (raidRules.reward.base + raidRules.reward.perShare / RAID_FIGHTERS + raidCrates) / 7;
  const goal = (goalRules.reward.coins + crate(goalRules.reward.crate)) / 7;
  const tier = businessTiers.find((t) => t.id === stageBiz[i]);
  const business = tier ? tier.perWorkerHour * tier.maxWorkers * bizHours[i]! * (1 - businessRules.upkeep) : 0;
  const petLevel = stagePetLevel[i]!;
  const pet = petLevel ? activities * (pets.parrot.perkAtMax * petLevel / petRules.maxLevel) - 2 * petRules.feed.cost : 0;
  const top100 = seasonRules.rewards.at(-1)!;
  const season = (top100.coins + crate(top100.crate)) / seasonRules.lengthDays;
  const vote = voteIncome(s.level);
  // Garden (content/garden.ts): an 8 h crop in every plot, harvested at each check-in
  const eightHour = crops.find((c) => c.growHours === 8)!;
  // Tide pool: a 12 h crop (Coral) in each bed, harvested at each check-in
  const coral = crops.find((c) => c.tide && c.growHours === 12)!;
  const garden = stagePlots[i]! * CHECKS_PER_DAY * (expectedHarvestProfit(eightHour) + expectedGiantBonus(eightHour))
    + stageTide[i]! * CHECKS_PER_DAY * expectedTideProfit(coral);
  // Pet expeditions (content/pets.ts): coins, ~6 materials (70% common, 30% fine) and a 5% collectible
  const expedition = petLevel >= expeditionRules.minPetLevel
    ? CHECKS_PER_DAY * (expectedExpeditionCoins(petLevel, 8, 'normal') + expeditionRules.materials(8) * (0.7 * 5 + 0.3 * 20) * (1 - 0.1 * 0.5) + 0.05 * 200)
    : 0;
  // Adventures (content/adventures.ts): 3 runs a day, spread over the regions the stage has tools for
  const regions: SkillId[] = [s.rod ? 'fish' : null, s.pickaxe ? 'mine' : null, s.weapon ? 'hunt' : null, s.shovel ? 'dig' : null].filter(Boolean) as SkillId[];
  const adventures = regions.length && s.level >= adventureRules.minLevel
    ? adventureRules.runsPerDay * regions.reduce((sum, r) => sum + expectedRunValue(r, s.area ?? 1), 0) / regions.length
    : 0;
  const sources = { activities, quests, drops, raid, goal, business, pet, season, vote, garden, expedition, adventures };
  const total = Object.values(sources).reduce((a, b) => a + b, 0);
  const base = HOURS * BASE_2A[i]!;
  // Votes are an optional bonus (top.gg): left out of the comparison with the 2a play baseline
  return { name: s.name, level: s.level, sources, total, base, over: (total - vote) / base - 1 };
});

