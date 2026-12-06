/**
 * Adventures at runtime (docs/ADVENTURES.md): runs live in memory (one per player), each step is granted as
 * it resolves, so a run that times out or is abandoned never loses anything already found.
 */
import { randomBytes } from 'node:crypto';
import { adventureRules, guideOf, scenes } from '../content/adventures';
import { isBookItem } from '../content/collection';
import { getItem } from '../content/items';
import { levelFromXp } from '../content/levels';
import { loreOf } from '../content/lore';
import { rarities } from '../content/rarity';
import { areas, skillInfo, type SkillId } from '../content/skills';
import { toolSets } from '../content/tools';
import { planRun, resolveChoice, stepsFor, findTable, type Choice, type RunPlan, type StepOutcome } from '../game/adventure';
import { areaLock } from '../game/skills';
import { UserError } from '../lib/errors';
import { timeLeft } from '../lib/format';
import { defaultRng, pick, type Rng } from '../lib/rng';
import { noteUse } from './commandStats';
import * as cooldowns from './cooldowns';
import { apply, getProfile, type Profile } from './economy';
import { grant } from './progression';

export const ADVENTURE_KEY = 'adventure';
/** Adventures open at this adventurer level (content/adventures.ts). */
export const ADVENTURE_MIN_LEVEL = adventureRules.minLevel;

export interface Run {
  id: string;
  userId: string;
  guildId: string | null;
  skill: SkillId;
  tier: number;
  plan: RunPlan;
  /** Scenes resolved so far (0-based index of the scene now showing). */
  step: number;
  /** Total scenes (Oct's cameo can add one). */
  total: number;
  finds: string[];
  materials: Record<string, number>;
  coins: number;
  skillXp: number;
  /** What the last choice gave, shown at the top of the next scene. */
  last: { choice: Choice; outcome: StepOutcome; line: string | null } | null;
  /** A lore page, once found on this run. */
  lore: { itemId: string; added: boolean } | null;
  /** When the current step stops waiting. */
  deadline: number;
  ended: 'done' | 'timeout' | null;
  shared: boolean;
  /** A choice is being resolved: a second click on the same step is ignored (claimed before any await). */
  resolving?: boolean;
  /** The finishing reward was paid (never twice). */
  finishPaid?: boolean;
}

const runs = new Map<string, Run>();
/** Finished runs, kept a little while for Share and the summary. */
const finished = new Map<string, Run>();
const timers = new Map<string, NodeJS.Timeout>();

export const activeRun = (userId: string): Run | undefined => runs.get(userId);
export const finishedRun = (runId: string): Run | undefined => finished.get(runId);

/** Why a player can't set off here, or null. */
export function blocker(p: Profile, skill: SkillId, tier: number): string | null {
  if (levelFromXp(p.account?.xp ?? 0).level < ADVENTURE_MIN_LEVEL) return `Adventures open at adventurer level ${ADVENTURE_MIN_LEVEL}.`;
  const lock = areaLock(p, skill, tier);
  if (lock) return `${areas[skill][tier - 1]!.name} needs ${lock}.`;
  const slot = skillInfo[skill].tool;
  const tool = p.tools?.[slot];
  if (!tool?.id) return `You need a ${toolSets[slot][0]!.name.toLowerCase()} first (/shop).`;
  if ((tool.durability ?? 0) < 1) return `Your ${getItem(tool.id)?.name ?? toolSets[slot].find((t) => t.id === tool.id)?.name ?? 'tool'} is broken. Repair it in /shop.`;
  return null;
}

/** The best open area of a region (a cameo's gift comes from there). */
function bestOpenArea(p: Profile, skill: SkillId): number {
  return [...areas[skill]].reverse().find((a) => !areaLock(p, skill, a.tier))?.tier ?? 1;
}

/** Every area a player could set off to now (for the picker), best first per region. */
export function openAreas(p: Profile): { skill: SkillId; tier: number }[] {
  const out: { skill: SkillId; tier: number }[] = [];
  for (const skill of ['fish', 'mine', 'hunt', 'dig'] as SkillId[]) {
    for (const a of areas[skill]) if (!areaLock(p, skill, a.tier)) out.push({ skill, tier: a.tier });
  }
  return out;
}

/** Starts a run: checks the area and tool, starts the 30-minute cooldown and wears the tool once. */
export async function startRun(userId: string, skill: SkillId, tier: number, guildId: string | null, rng: Rng = defaultRng, now = Date.now()): Promise<Run> {
  const p = await getProfile(userId);
  const why = blocker(p, skill, tier);
  if (why) throw new UserError(why);
  if (runs.has(userId)) throw new UserError("You're already on an adventure. Finish that one first.");
  const claim = await cooldowns.claim(userId, ADVENTURE_KEY, adventureRules.cooldown * 1000);
  if (!claim.ok) throw new UserError(`Your next adventure is ready in ${timeLeft(claim.remainingMs)}.`);
  const slot = skillInfo[skill].tool;
  try {
    await apply(userId, { inc: { [`tools.${slot}.durability`]: -1 }, where: { [`tools.${slot}.durability`]: { $gte: 1 } } }, { source: 'adventure.start' });
  } catch {
    await cooldowns.release(userId, ADVENTURE_KEY);
    throw new UserError('Your tool broke just now. Repair it in /shop.');
  }
  const plan = planRun(skill, tier, rng);
  const run: Run = {
    id: randomBytes(4).toString('hex'), userId, guildId, skill, tier, plan, step: 0, total: stepsFor(tier),
    finds: [], materials: {}, coins: 0, skillXp: 0, last: null, lore: null, deadline: now + adventureRules.stepMs, ended: null, shared: false,
  };
  runs.set(userId, run);
  noteUse(`adventure.start.${skill}_${tier}`, { userId, guildId });
  return run;
}

/** The choices the current step offers. */
export function choicesAt(run: Run): Choice[] {
  const out: Choice[] = ['safe', run.plan.cameoAt === run.step && run.plan.cameo ? 'cameo' : 'risky'];
  if (run.plan.trickAt === run.step) out.push('trick');
  return out;
}

/** The scene showing now (Oct's extra step reuses a scene that wasn't drawn). */
export function sceneAt(run: Run) {
  const list = scenes[run.skill];
  const idx = run.plan.scenes[run.step] ?? run.plan.scenes[0]!;
  return list[idx]!;
}

/** A lore page: an item from this area you haven't found that has lore (rare or better). */
function lorePage(p: Profile, skill: SkillId, tier: number, rng: Rng): string | null {
  const found = new Set((p.book?.found ?? []) as string[]);
  const ids = findTable(skill, tier, 0).map((x) => x.itemId)
    .filter((id) => isBookItem(id) && !found.has(id) && loreOf(id) && rarities.indexOf((getItem(id)?.rarity ?? 'common') as never) >= rarities.indexOf('rare'));
  return ids.length ? pick(ids, rng) : null;
}

/** Resolves a choice: grants what it gave, moves to the next scene or ends the run. */
export async function choose(userId: string, runId: string, step: number, choice: Choice, rng: Rng = defaultRng, now = Date.now()): Promise<Run> {
  const run = runs.get(userId);
  if (!run || run.id !== runId) throw new UserError('That adventure is over. Start a new one from /map.');
  if (run.step !== step) return run;   // a double click: show the run as it is
  // Claim the step before any await, so two clicks can't both pay it
  if (run.resolving || run.ended) return run;
  run.resolving = true;
  try {
    return await resolveStep(run, choice, rng, now);
  } finally {
    run.resolving = false;
  }
}

async function resolveStep(run: Run, choice: Choice, rng: Rng, now: number): Promise<Run> {
  const userId = run.userId;
  if (now > run.deadline) {
    endRun(run, 'timeout');
    return run;
  }
  if (!choicesAt(run).includes(choice)) throw new UserError("That choice isn't on offer here.");
  const cameo = run.plan.cameoAt === run.step ? run.plan.cameo : null;
  const lowest = run.finds.slice().sort((a, b) => (getItem(a)?.sellPrice ?? 0) - (getItem(b)?.sellPrice ?? 0))[0] ?? null;
  const p = await getProfile(userId);
  const outcome = resolveChoice(run.skill, run.tier, choice, rng, {
    cameo,
    cameoArea: cameo?.kind === 'gem' ? bestOpenArea(p, 'mine') : cameo?.kind === 'animal' ? bestOpenArea(p, 'hunt') : 1,
    lowest,
  });
  let items = Object.fromEntries(Object.entries(outcome.items).filter(([, q]) => q !== 0));
  const trade = choice === 'cameo' && cameo?.kind === 'trade';
  try {
    await grant(userId, { wallet: outcome.coins || undefined, items, inc: { [`skills.${run.skill}`]: outcome.skillXp, 'stats.adventureSteps': 1 } },
      { source: 'adventure', guildId: run.guildId, meta: { skill: run.skill, tier: run.tier, choice } });
  } catch (err) {
    // Only Marlo's trade can fail on its own: the find it swaps was sold mid-run. Then he just gives his fish.
    if (!trade) throw err;
    items = Object.fromEntries(Object.entries(items).filter(([, q]) => q > 0));
    await grant(userId, { items, inc: { [`skills.${run.skill}`]: outcome.skillXp, 'stats.adventureSteps': 1 } }, { source: 'adventure', guildId: run.guildId });
  }
  for (const [id, q] of Object.entries(items)) {
    if (getItem(id)?.type === 'resource') run.materials[id] = (run.materials[id] ?? 0) + q;
    else if (q > 0) run.finds.push(id);
    else run.finds.splice(run.finds.indexOf(id), 1);
  }
  run.coins += outcome.coins;
  run.skillXp += outcome.skillXp;
  run.last = { choice, outcome, line: choice === 'cameo' ? cameo?.after ?? null : choice === 'trick' ? sceneAt(run).trick?.line ?? null : outcome.failed ? sceneAt(run).fail : null };
  if (choice === 'cameo' && cameo?.kind === 'extraStep') {
    const unused = scenes[run.skill].map((_, i) => i).filter((i) => !run.plan.scenes.includes(i));
    run.plan.scenes.push(unused.length ? pick(unused, rng) : run.plan.scenes[0]!);
    run.total += 1;
  }
  noteUse(`adventure.choice.${choice}`, { userId, guildId: run.guildId });
  run.step += 1;
  if (run.plan.loreAt === run.step - 1 && !run.lore) {
    const id = lorePage(p, run.skill, run.tier, rng);
    if (id) run.lore = { itemId: id, added: false };
  }
  if (run.step >= run.total) {
    if (!run.finishPaid) {
      run.finishPaid = true;
      await grant(userId, { inc: { 'account.xp': adventureRules.finishXp, 'stats.adventures': 1 } }, { source: 'adventure.done', guildId: run.guildId });
      noteUse('adventure.done', { userId, guildId: run.guildId });
    }
    endRun(run, 'done');
  } else run.deadline = now + adventureRules.stepMs;
  return run;
}

/** Ends a run (finished or timed out). Everything was granted as it happened. */
export function endRun(run: Run, why: 'done' | 'timeout'): void {
  run.ended = why;
  runs.delete(run.userId);
  clearTimer(run.userId);
  finished.set(run.id, run);
  setTimeout(() => finished.delete(run.id), 30 * 60_000).unref?.();
}

/** Calls `onTimeout` if the current step isn't answered in time (the run ends, loot kept). */
export function armTimer(run: Run, onTimeout: (run: Run) => void | Promise<void>): void {
  clearTimer(run.userId);
  const ms = Math.max(0, run.deadline - Date.now());
  const t = setTimeout(() => {
    const live = runs.get(run.userId);
    if (!live || live.id !== run.id || live.ended) return;
    endRun(live, 'timeout');
    Promise.resolve(onTimeout(live)).catch(() => undefined);
  }, ms);
  t.unref?.();
  timers.set(run.userId, t);
}

function clearTimer(userId: string): void {
  const t = timers.get(userId);
  if (t) clearTimeout(t);
  timers.delete(userId);
}

/** The guide of a run (for views). */
export const guideFor = (run: Pick<Run, 'skill'>) => guideOf[run.skill];

/** For tests: forget every run. */
export function resetRunsForTest(): void {
  for (const k of timers.keys()) clearTimer(k);
  runs.clear();
  finished.clear();
}
