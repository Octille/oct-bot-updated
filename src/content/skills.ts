import type { ToolSlot } from './tools';

/**
 * Skills and areas (docs/ECONOMY-REWORK.md 2.1; approved 2026-12-06).
 * One skill per gathering activity, levels 1–50, separate from the adventurer level. Skill levels unlock
 * areas: each has its own finds (on top of the first area's), a little more rarity luck and better
 * shiny odds, and wears tools faster. Areas never multiply coins; the income guard test keeps hourly
 * income within +5% of BALANCE.md.
 */
export type SkillId = 'fish' | 'mine' | 'hunt' | 'dig';
export const SKILLS: readonly SkillId[] = ['fish', 'mine', 'hunt', 'dig'];

export const skillInfo: Record<SkillId, { name: string; emoji: string; tool: ToolSlot; toolName: string }> = {
  fish: { name: 'Fishing', emoji: '🎣', tool: 'rod', toolName: 'rod' },
  mine: { name: 'Mining', emoji: '⛏️', tool: 'pickaxe', toolName: 'pickaxe' },
  hunt: { name: 'Hunting', emoji: '🏹', tool: 'weapon', toolName: 'weapon' },
  dig: { name: 'Digging', emoji: '🪏', tool: 'shovel', toolName: 'shovel' },
};

export const MAX_SKILL_LEVEL = 50;

/**
 * Skill XP per action, set so each skill gets about 600 XP per active hour used on cooldown
 * (fish every 3 min, hunt 4, mine and dig 5). A rare find gives +50%, epic or better +150%;
 * a miss (fish got away, hunt missed, cave-in) gives a third.
 */
export const skillXp = {
  base: { fish: 30, hunt: 40, mine: 50, dig: 50 } as Record<SkillId, number>,
  rareBonus: 0.5,
  epicBonus: 1.5,
  missFactor: 1 / 3,
} as const;

/** Total skill XP to reach level n: 25 × (n − 1)². Level 10 ≈ 3.4 h of that activity, 25 ≈ 24 h, 50 ≈ 100 h. */
export const totalXpForSkillLevel = (n: number): number => 25 * (Math.max(1, n) - 1) ** 2;

/** Starting levels from past stats are capped here (docs/ECONOMY-REWORK.md 10). */
export const SEED_CAP_LEVEL = 25;

export interface Area {
  tier: number;
  name: string;
  emoji: string;
  /** Skill level needed. */
  level: number;
  /** Tool tier needed (content/tools.ts order: 1 = the first tool). */
  toolTier: number;
  /** Extra rarity luck points. */
  luck: number;
  /** Chance of a shiny find. */
  shiny: number;
  /** Tool wear multiplier. */
  wear: number;
  blurb: string;
}

/**
 * What every activity's areas share, by tier. Luck and wear stay small (at most +0.75 luck and
 * +6% wear) so tool wear stays at 10–15% of income and late-game daily income under +25% vs the 2a
 * baseline (BALANCE.md design targets; the doc's 1.6× wear would push wear to ~22% late game).
 */
const tiers = [
  { tier: 1, level: 1, toolTier: 1, luck: 0, shiny: 1 / 256, wear: 1 },
  { tier: 2, level: 10, toolTier: 2, luck: 0.25, shiny: 1 / 224, wear: 1.03 },
  { tier: 3, level: 20, toolTier: 3, luck: 0.5, shiny: 1 / 192, wear: 1.04 },
  { tier: 4, level: 30, toolTier: 4, luck: 0.6, shiny: 1 / 160, wear: 1.05 },
  { tier: 5, level: 45, toolTier: 5, luck: 0.75, shiny: 1 / 128, wear: 1.05 },
] as const;

const named = (list: [string, string, string][]): Area[] => list.map(([name, emoji, blurb], i) => ({ ...tiers[i]!, name, emoji, blurb }));

export const areas: Record<SkillId, readonly Area[]> = {
  fish: named([
    ['Pond', '🪷', 'Calm water and the usual suspects.'],
    ['River', '🏞️', 'Fast water: eels, pike and the odd sturgeon.'],
    ['Reef', '🪸', 'Bright colours, sharp spines.'],
    ['Deep Sea', '🌊', 'Things that have never seen the sun.'],
    ['Abyss', '🕳️', 'Nobody knows how deep it goes.'],
  ]),
  mine: named([
    ['Quarry', '🪨', 'Open rock and honest work.'],
    ['Copper Caves', '🟫', 'Green-stained walls full of copper ore.'],
    ['Crystal Grotto', '🔮', 'Geodes the size of rooms.'],
    ['Magma Depths', '🌋', 'Hot enough to melt a cheap pickaxe.'],
    ['Void Rift', '🌌', 'A crack in the world. Mind the edge.'],
  ]),
  hunt: named([
    ['Meadow', '🌾', 'Open grass and easy game.'],
    ['Forest', '🌲', 'Dark trees, careful animals.'],
    ['Tundra', '🏔️', 'Cold, white and very quiet.'],
    ['Jungle', '🌴', 'Everything here wants to eat you.'],
    ['Badlands', '🏜️', 'Thunder on the horizon.'],
  ]),
  dig: named([
    ['Beach', '🏖️', 'Sand, bottles and the occasional chest.'],
    ['Old Town', '🏚️', 'Under the cobbles, centuries of lost things.'],
    ['Desert Ruins', '🏜️', 'Fossils, if you dig carefully.'],
    ['Glacier', '🧊', 'Ice Age bones, frozen solid.'],
    ['Sunken City', '🏛️', 'Drained for one tide only. Hurry.'],
  ]),
};

/** Pickaxes have 7 tiers; the Drill and Excavator count as tier 5 for areas. */
export const maxAreaToolTier = 5;
