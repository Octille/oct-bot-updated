/**
 * Adventures, the pure part (docs/ADVENTURES.md): finds from an area's existing tables, the run plan, what a
 * choice gives, and the expected value of a run (BALANCE.md "Adventures", the income model and the tests).
 */
import { adventureRules, cameos, guideOf, scenes, type Cameo } from '../content/adventures';
import { crimeLoot } from '../content/crime';
import { treasureRarityWeights, treasures, digLuckPerPoint } from '../content/digging';
import { fishSpecies } from '../content/fishing';
import { animalRarityWeights, animals, huntLuckPerPoint } from '../content/hunting';
import { getItem } from '../content/items';
import { rarities, type Rarity } from '../content/rarity';
import { areas, skillXp, type SkillId } from '../content/skills';
import { chance, defaultRng, pick, shuffle, weighted, type Rng } from '../lib/rng';
import { inArea, rarityWeights } from './fishing';
import { boostedWeights } from './loot';
import { expectedMaterialValue, rollMaterials } from './materials';
import { gemPool } from './mining';

export type Choice = 'safe' | 'risky' | 'trick' | 'cameo';
const tierOf = (area: number) => Math.min(5, Math.max(1, area));
export const stepsFor = (area: number) => adventureRules.steps[tierOf(area) - 1]!;
export const safeCoinsFor = (area: number) => adventureRules.safeCoins[tierOf(area) - 1]!;
const sell = (id: string) => getItem(id)?.sellPrice ?? 0;
const rarityOf = (id: string): Rarity => (getItem(id)?.rarity as Rarity | undefined) ?? 'common';

/** What an area can give, by rarity weight (fish, animals, treasures) or gem weight (the Caves). */
export function findTable(skill: SkillId, area: number, luck: number): { itemId: string; weight: number }[] {
  if (skill === 'mine') return gemPool(area, luck).map((g) => ({ itemId: g.itemId, weight: g.weight }));
  const [list, weights] = skill === 'fish'
    ? [inArea(fishSpecies, area), rarityWeights(luck)]
    : skill === 'hunt'
      ? [inArea(animals, area), boostedWeights(animalRarityWeights, luck, huntLuckPerPoint)]
      : [inArea(treasures, area), boostedWeights(treasureRarityWeights, luck, digLuckPerPoint)];
  const out: { itemId: string; weight: number }[] = [];
  for (const r of rarities) {
    const of = (list as readonly { id: string; rarity: Rarity }[]).filter((x) => x.rarity === r);
    for (const x of of) out.push({ itemId: x.id, weight: weights[r] / of.length });
  }
  return out.filter((x) => x.weight > 0);
}

/** One find from the area. `rerolls`: a common is rolled again this many times (the guide's trick). */
export function rollFind(skill: SkillId, area: number, luck: number, rng: Rng = defaultRng, rerolls = 0): string {
  const table = findTable(skill, area, luck);
  let id = weighted(table, (x) => x.weight, rng).itemId;
  for (let i = 0; i < rerolls && rarityOf(id) === 'common'; i++) id = weighted(table, (x) => x.weight, rng).itemId;
  return id;
}

/** Expected sell value of one find (for the balance checks). */
export function expectedFind(skill: SkillId, area: number, luck: number, minUncommon = false): number {
  const table = findTable(skill, area, luck).filter((x) => !minUncommon || rarityOf(x.itemId) !== 'common');
  const total = table.reduce((s, x) => s + x.weight, 0);
  return table.reduce((s, x) => s + (x.weight / total) * sell(x.itemId), 0);
}

/** Skill XP for one step: half the activity's per-action XP, with its rare/epic bonuses. */
export function stepXp(skill: SkillId, itemId: string | null): number {
  const base = skillXp.base[skill] * adventureRules.stepXpShare;
  if (!itemId) return Math.round(base);
  const i = rarities.indexOf(rarityOf(itemId));
  const bonus = i >= rarities.indexOf('epic') ? skillXp.epicBonus : i >= rarities.indexOf('rare') ? skillXp.rareBonus : 0;
  return Math.round(base * (1 + bonus));
}

export interface RunPlan {
  /** Scene indexes (into scenes[skill]) in play order. */
  scenes: number[];
  /** The step (0-based) a cameo appears on, and who. */
  cameoAt: number | null;
  cameo: Cameo | null;
  /** The step a lore page turns up on. */
  loreAt: number | null;
  /** The one step that offers the guide's trick (the first trick scene), if any. */
  trickAt: number | null;
}

/** Plans a run: which scenes (no repeats), and whether a cameo or a lore page turns up (each at most once). */
export function planRun(skill: SkillId, area: number, rng: Rng = defaultRng): RunPlan {
  const n = stepsFor(area);
  const order = shuffle(scenes[skill].map((_, i) => i), rng).slice(0, n);
  const guide = guideOf[skill];
  const cameoAt = chance(adventureRules.cameoChance, rng) ? Math.floor(rng.next() * n) : null;
  const cameo = cameoAt !== null ? pick(cameos.filter((c) => c.npc !== guide), rng) : null;
  const loreAt = chance(adventureRules.loreChance, rng) ? Math.floor(rng.next() * n) : null;
  const first = order.findIndex((i) => scenes[skill][i]!.trick);
  return { scenes: order, cameoAt, cameo, loreAt, trickAt: first >= 0 ? first : null };
}

export interface StepOutcome {
  items: Record<string, number>;
  coins: number;
  skillXp: number;
  /** The best find this step (for the result line), or null. */
  find: string | null;
  /** Risky found nothing. */
  failed: boolean;
}

const areaOf = (skill: SkillId, area: number) => areas[skill][tierOf(area) - 1]!;
const shinyOf = (skill: SkillId, area: number, id: string, rng: Rng) => (getItem(`${id}_s`) && chance(areaOf(skill, area).shiny, rng) ? `${id}_s` : id);

/**
 * What a choice gives. `cameoSkillArea` is the best open area of the cameo's own region (Grit: Caves, Wren: Wilds),
 * and `lowest` the run's lowest find so far (Marlo's trade).
 */
export function resolveChoice(skill: SkillId, area: number, choice: Choice, rng: Rng = defaultRng, opts: { cameo?: Cameo | null; cameoArea?: number; lowest?: string | null } = {}): StepOutcome {
  const luck = areaOf(skill, area).luck;
  const one = (id: string, extra: Record<string, number> = {}): StepOutcome => {
    const got = shinyOf(skill, area, id, rng);
    return { items: { [got]: 1, ...extra }, coins: 0, skillXp: stepXp(skill, got), find: got, failed: false };
  };
  // The Caves' non-gem find: an ore pocket (two rolls of materials)
  const orePocket = (): StepOutcome => {
    const items = rollMaterials(skill, area, rng);
    for (const [id, n] of Object.entries(rollMaterials(skill, area, rng))) items[id] = (items[id] ?? 0) + n;
    return { items, coins: 0, skillXp: stepXp(skill, null), find: null, failed: false };
  };
  if (choice === 'safe') {
    return { items: rollMaterials(skill, area, rng), coins: safeCoinsFor(area), skillXp: stepXp(skill, null), find: null, failed: false };
  }
  if (choice === 'risky') {
    if (!chance(adventureRules.riskyChance, rng)) return { items: {}, coins: 0, skillXp: Math.round(stepXp(skill, null) * skillXp.missFactor), find: null, failed: true };
    if (skill === 'mine' && !chance(adventureRules.cavesGemShare, rng)) return orePocket();
    return one(rollFind(skill, area, luck + adventureRules.riskyLuck, rng));
  }
  if (choice === 'trick') {
    const mat = rollMaterials(skill, area, rng);
    const firstMat = Object.keys(mat)[0];
    if (skill === 'mine' && !chance(adventureRules.cavesGemShare, rng)) return orePocket();
    return one(rollFind(skill, area, luck, rng), firstMat ? { [firstMat]: 1 } : {});
  }
  // Cameos
  const c = opts.cameo;
  if (!c) return { items: {}, coins: 0, skillXp: 0, find: null, failed: true };
  if (c.kind === 'extraStep') return { items: rollMaterials(skill, area, rng), coins: safeCoinsFor(area), skillXp: stepXp(skill, null), find: null, failed: false };
  if (c.kind === 'trade') {
    if (!opts.lowest) return one(rollFind('fish', 1, 0, rng));
    const r = rarities.indexOf(rarityOf(opts.lowest));
    const up = rarities[Math.min(rarities.length - 2, r + 1)]!;
    const fish = inArea(fishSpecies, 1).filter((f) => f.rarity === up);
    const got = pick(fish.length ? fish : inArea(fishSpecies, 1), rng).id;
    return { items: { [opts.lowest]: -1, [got]: 1 }, coins: 0, skillXp: 0, find: got, failed: false };
  }
  if (c.kind === 'gem' || c.kind === 'animal') {
    const from: SkillId = c.kind === 'gem' ? 'mine' : 'hunt';
    const table = findTable(from, opts.cameoArea ?? 1, 0).filter((x) => rarities.indexOf(rarityOf(x.itemId)) <= rarities.indexOf('rare'));
    const got = weighted(table, (x) => x.weight, rng).itemId;
    return { items: { [got]: 1 }, coins: 0, skillXp: 0, find: got, failed: false };
  }
  const got = weighted(crimeLoot, (l) => l.weight, rng).itemId;
  return { items: { [got]: 1 }, coins: 0, skillXp: 0, find: got, failed: false };
}

/** Expected value of one step for each choice (coins + finds and materials at their sell price). */
export function expectedStep(skill: SkillId, area: number): { safe: number; risky: number; trick: number } {
  const luck = areaOf(skill, area).luck;
  const mats = expectedMaterialValue(area);
  const gem = skill === 'mine' ? adventureRules.cavesGemShare : 1;
  const safe = mats + safeCoinsFor(area);
  const risky = adventureRules.riskyChance * (gem * expectedFind(skill, area, luck + adventureRules.riskyLuck) + (1 - gem) * 2 * mats);
  const trick = gem * (expectedFind(skill, area, luck) + mats / 1.3) + (1 - gem) * 2 * mats;
  return { safe, risky, trick };
}

/** Chance a run offers the trick (once): at least one of the region's trick scenes among the n drawn. */
export function trickChance(skill: SkillId, area: number): number {
  const total = scenes[skill].length;
  const plain = scenes[skill].filter((s) => !s.trick).length;
  const n = stepsFor(area);
  if (n > plain) return 1;
  let none = 1;
  for (let i = 0; i < n; i++) none *= (plain - i) / (total - i);
  return 1 - none;
}

/**
 * Expected value of a run, for a player who picks Risky half the time and takes the guide's trick when it's
 * offered (once a run, if a trick scene is drawn). Cameos and lore pages are rare and left out. BALANCE.md "Adventures".
 */
export function expectedRunValue(skill: SkillId, area: number): number {
  const e = expectedStep(skill, area);
  const t = trickChance(skill, area);
  return t * e.trick + (stepsFor(area) - t) * (e.safe + e.risky) / 2;
}

/** The best a player can expect: the trick when offered, else the better of Safe and Risky every time. */
export function bestRunValue(skill: SkillId, area: number): number {
  const e = expectedStep(skill, area);
  const t = trickChance(skill, area);
  return t * e.trick + (stepsFor(area) - t) * Math.max(e.safe, e.risky);
}
