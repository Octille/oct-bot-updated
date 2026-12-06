import { getCosmetic } from '../content/cosmetics';
import { fishSpecies } from '../content/fishing';
import { animals } from '../content/hunting';
import { STARTER_DONE, STARTER_SKIPPED, STARTER_STEPS } from '../content/starter';
import { areas, skillInfo } from '../content/skills';
import { CHAIN_DONE, CHAIN_LENGTH, getNpc, npcs, voiceLine, voiceOf, type ChainStep, type Counter, type NpcId } from '../content/townsfolk';
import { areasReached, skillLevel, skillXpOf } from '../game/skills';
import { EconomyError, UserError } from '../lib/errors';
import { User } from '../models/User';
import { noteUse } from './commandStats';
import { getProfile, type Profile } from './economy';
import { grant, type LevelUp } from './progression';
import { statValue } from './quests';

/**
 * The townsfolk chains (content/townsfolk.ts). A chain starts when you meet the townsperson in /adventure;
 * progress is the growth of a counter since the step started (or a total, for book pages), so activities
 * need no extra tracking beyond a few stats. A finished step is claimed by talking to them: one write
 * checks the step number, pays the XP and starts the next step, so a step can't be paid twice.
 */
type Src = Pick<Profile, 'stats' | 'fishdex' | 'book' | 'town' | 'onboarding' | 'migratedFromV2'>;

const RARE_UP = new Set(['rare', 'epic', 'legendary', 'mythic']);
const EPIC_LOOT = ['crime_ring', 'crime_bond', 'crime_painting'];

/** A counter's value now (content/townsfolk.ts Counter). */
export function counterOf(p: Partial<Src>, c: Counter): number {
  const s = p as Pick<Profile, 'stats'>;
  const dex = (p.fishdex ?? {}) as Record<string, { caught?: number }>;
  const found = new Set((p.book?.found ?? []) as string[]);
  switch (c) {
    case 'rareFish': return fishSpecies.filter((f) => RARE_UP.has(f.rarity)).reduce((n, f) => n + (dex[f.id]?.caught ?? 0), 0);
    case 'fishSpecies': return fishSpecies.filter((f) => found.has(f.id) || (dex[f.id]?.caught ?? 0) > 0).length;
    case 'animalSpecies': return animals.filter((a) => found.has(a.id)).length;
    case 'crimeWins': return statValue(s, 'crimes') - statValue(s, 'crimesFailed');
    case 'epicLoot': return EPIC_LOOT.reduce((n, id) => n + statValue(s, `crimeLootItems.${id}`), 0);
    default: return statValue(s, c.slice('stats.'.length));
  }
}

/** Getting started is behind you (finished, skipped, or a veteran who never needed it). */
export function prologueDone(p: Partial<Src>): boolean {
  const step = p.onboarding?.step ?? 0;
  return step >= STARTER_DONE || step === STARTER_SKIPPED || !!p.migratedFromV2 || !!p.onboarding?.crateClaimed;
}

export interface ChainView {
  npc: NpcId;
  /** 0 not met yet, 1–5 the step you're on, 6 finished. */
  step: number;
  /** The current step (null when not met or finished). */
  current: ChainStep | null;
  progress: number;
  target: number;
  /** The current step is done and waiting to be claimed (talk to them). */
  claimable: boolean;
}

/** Where a chain stands for this player. */
export function chainOf(p: Partial<Src>, id: NpcId): ChainView {
  const npc = getNpc(id)!;
  if (id === 'oct') {
    // Steps 1–4 are getting started; step 5 is opening /map
    if ((p.town?.oct?.step ?? 0) >= CHAIN_DONE) return { npc: id, step: CHAIN_DONE, current: null, progress: 0, target: 0, claimable: false };
    if (!prologueDone(p)) {
      const step = Math.min(STARTER_STEPS.length, Math.max(1, p.onboarding?.step ?? 1));
      return { npc: id, step, current: npc.steps[step - 1]!, progress: 0, target: 1, claimable: false };
    }
    const last = npc.steps[CHAIN_LENGTH - 1]!;
    const progress = Math.min(1, counterOf(p, last.counter));
    return { npc: id, step: CHAIN_LENGTH, current: last, progress, target: 1, claimable: progress >= 1 };
  }
  const state = p.town?.[id] as { step?: number; base?: number } | undefined;
  const step = state?.step ?? 0;
  if (step < 1 || step > CHAIN_LENGTH) return { npc: id, step: step > CHAIN_LENGTH ? CHAIN_DONE : 0, current: null, progress: 0, target: 0, claimable: false };
  const current = npc.steps[step - 1]!;
  const value = counterOf(p, current.counter);
  const progress = Math.max(0, Math.min(current.target, current.absolute ? value : value - (state?.base ?? 0)));
  return { npc: id, step, current, progress, target: current.target, claimable: progress >= current.target };
}

export function chainDone(p: Partial<Src>, id: NpcId): boolean {
  return chainOf(p, id).step >= CHAIN_DONE;
}

/** Meets a townsperson: their chain starts at step 1 (progress counts from now). */
export async function meet(userId: string, id: NpcId, guildId?: string | null): Promise<void> {
  if (id === 'oct') return;
  const npc = getNpc(id);
  if (!npc) throw new UserError("I don't know who that is.");
  const p = await getProfile(userId);
  if ((p.town?.[id]?.step ?? 0) !== 0) return;
  const base = counterOf(p, npc.steps[0]!.counter);
  const res = await User.updateOne({ _id: userId, [`town.${id}.step`]: { $in: [0, null] } }, { $set: { [`town.${id}.step`]: 1, [`town.${id}.base`]: base } });
  if (res.modifiedCount) noteUse(`quest.talk.${id}`, { userId, guildId });
}

export interface Claimed {
  npc: NpcId;
  step: number;
  done: string;
  /** The next step's opening line (null when the chain is finished). */
  next: ChainStep | null;
  xp: number;
  skillXp: ChainStep['skillXp'] | null;
  /** Skill level reached, if the XP raised it, and areas it opened. */
  skillLevel: number | null;
  areasOpened: string[];
  levelUp: LevelUp | null;
  /** Finished the chain: the title (and recipe) it gave. */
  title: string | null;
  recipe: string | null;
}

/** Claims the current step (it must be done): pays it and starts the next one, in one write. */
export async function claimStep(userId: string, id: NpcId, guildId?: string | null): Promise<Claimed> {
  const npc = getNpc(id);
  if (!npc) throw new UserError("I don't know who that is.");
  const p = await getProfile(userId);
  const view = chainOf(p, id);
  if (!view.current || !view.claimable) throw new UserError(view.step >= CHAIN_DONE ? `You've finished ${npc.name}'s errands.` : `${npc.name} is still waiting: ${view.current?.task ?? 'meet them first'}.`);
  const step = view.step;
  const last = step === CHAIN_LENGTH;
  const s = view.current;
  const next = last ? null : npc.steps[step]!;
  const owned = new Set((p.cosmetics?.owned ?? []) as string[]);
  const title = last && !owned.has(npc.title) ? npc.title : null;
  const where = id === 'oct' ? { 'town.oct.step': { $ne: CHAIN_DONE } } : { [`town.${id}.step`]: step };
  const set = id === 'oct'
    ? { 'town.oct.step': CHAIN_DONE }
    : { [`town.${id}.step`]: step + 1, [`town.${id}.base`]: next ? counterOf(p, next.counter) : 0 };
  let res;
  try {
    res = await grant(userId, {
      inc: { ...(s.skillXp ? { [`skills.${s.skillXp.skill}`]: s.skillXp.xp } : {}), ...(s.xp ? { 'account.xp': s.xp } : {}) },
      set,
      ...(title ? { addToSet: { 'cosmetics.owned': [title] } } : {}),
      where,
    }, { source: 'townsfolk', meta: { npc: id, step }, countEarned: false });
  } catch (err) {
    if (err instanceof EconomyError) throw new UserError('You already claimed that one.');
    throw err;
  }
  noteUse(`quest.step.${id}.${step}`, { userId, guildId });
  if (last) noteUse(`quest.done.${id}`, { userId, guildId });
  let level: number | null = null;
  let opened: string[] = [];
  if (s.skillXp) {
    const before = skillXpOf(p, s.skillXp.skill);
    const after = before + s.skillXp.xp;
    if (skillLevel(after) > skillLevel(before)) level = skillLevel(after);
    opened = areasReached(s.skillXp.skill, before, after).map((a) => `${a.emoji} ${a.name}`);
  }
  return {
    npc: id, step, done: s.done, next, xp: s.xp, skillXp: s.skillXp ?? null, skillLevel: level, areasOpened: opened,
    levelUp: res.levelUp, title: last ? npc.title : null, recipe: last ? npc.recipe ?? null : null,
  };
}

/** "Fishing 12" for a claim's skill level-up. */
export function skillLevelText(c: Claimed): string | null {
  return c.skillXp && c.skillLevel ? `${skillInfo[c.skillXp.skill].emoji} **${skillInfo[c.skillXp.skill].name} ${c.skillLevel}!**` : null;
}

export function titleName(id: string | null): string | null {
  return id ? String(getCosmetic(id)?.value ?? id) : null;
}

/** Records that /map was opened (Oct's last step). */
export async function noteMapOpened(userId: string, guildId?: string | null): Promise<void> {
  noteUse('map.open', { userId, guildId });
  await User.updateOne({ _id: userId, 'stats.mapOpened': { $not: { $gte: 1 } } }, { $set: { 'stats.mapOpened': 1 } });
}

/** Townsfolk with a finished step waiting to be claimed (for the journal and results). */
export function waiting(p: Partial<Src>): NpcId[] {
  return npcs.filter((n) => chainOf(p, n.id).claimable).map((n) => n.id);
}

/**
 * The townsperson's line under an activity result: "wants a word" when their step is ready to claim,
 * otherwise a rotating line for the area (content/townsfolk.ts voiceLines).
 */
export function voiceNote(p: Partial<Src> & Pick<Profile, 'areas'>, activity: string, now = Date.now()): string | null {
  const id = voiceOf[activity];
  if (!id) return null;
  const npc = getNpc(id)!;
  if (chainOf(p, id).claimable) return `-# ${npc.emoji} **${npc.name} wants a word.** Talk to them from your /menu.`;
  const tier = activity === 'crime' ? null : Math.min(5, Math.max(1, (p.areas as Record<string, number> | undefined)?.[activity] ?? 1));
  const line = voiceLine(tier ? `${activity}_${tier}` : activity, now);
  return line ? `-# ${npc.emoji} ${npc.name}: “${line}”` : null;
}

/** The area names a chain step needs (for /adventure: "River is locked: Fishing 10"). */
export function areaName(skill: keyof typeof areas, tier: number): string {
  return areas[skill][tier - 1]?.name ?? '';
}
