import { areas, MAX_SKILL_LEVEL, maxAreaToolTier, skillInfo, skillXp, totalXpForSkillLevel, type Area, type SkillId } from '../content/skills';
import { rarities, type Rarity } from '../content/rarity';
import { toolSets } from '../content/tools';
import { chance, defaultRng, type Rng } from '../lib/rng';

/** What skills need from a profile. */
export interface SkillSource {
  skills?: Partial<Record<SkillId, number>> | null;
  areas?: Partial<Record<SkillId, number>> | null;
  tools?: Partial<Record<string, { id?: string | null } | null>> | null;
}

export function skillLevel(xp: number): number {
  let n = 1;
  while (n < MAX_SKILL_LEVEL && xp >= totalXpForSkillLevel(n + 1)) n++;
  return n;
}

export const skillXpOf = (p: SkillSource, skill: SkillId): number => p.skills?.[skill] ?? 0;
export const levelOf = (p: SkillSource, skill: SkillId): number => skillLevel(skillXpOf(p, skill));

/** XP into the current level and needed for the next (null at the cap). */
export function levelProgress(xp: number): { level: number; into: number; needed: number | null } {
  const level = skillLevel(xp);
  if (level >= MAX_SKILL_LEVEL) return { level, into: 0, needed: null };
  return { level, into: xp - totalXpForSkillLevel(level), needed: totalXpForSkillLevel(level + 1) - totalXpForSkillLevel(level) };
}

/** Skill XP for one action: the activity's base, more for rare finds, a third for a miss. */
export function xpForAction(skill: SkillId, rarity: Rarity | null, success = true): number {
  const base = skillXp.base[skill];
  if (!success) return Math.round(base * skillXp.missFactor);
  const r = rarity ? rarities.indexOf(rarity) : 0;
  const bonus = r >= rarities.indexOf('epic') ? skillXp.epicBonus : r >= rarities.indexOf('rare') ? skillXp.rareBonus : 0;
  return Math.round(base * (1 + bonus));
}

/** The equipped tool's tier for areas (1 = the first tool; pickaxes above Diamond count as 5). 0 = none. */
export function toolTier(p: SkillSource, skill: SkillId): number {
  const slot = skillInfo[skill].tool;
  const id = p.tools?.[slot]?.id;
  const index = toolSets[slot].findIndex((t) => t.id === id);
  return index < 0 ? 0 : Math.min(maxAreaToolTier, index + 1);
}

export function areaOf(skill: SkillId, tier: number): Area {
  return areas[skill][Math.min(Math.max(1, tier), 5) - 1]!;
}

/** Why an area is locked, or null if it's open. */
export function areaLock(p: SkillSource, skill: SkillId, tier: number): string | null {
  const a = areaOf(skill, tier);
  const level = levelOf(p, skill);
  const missing: string[] = [];
  if (level < a.level) missing.push(`${skillInfo[skill].name} ${a.level}`);
  if (a.toolTier > 1 && toolTier(p, skill) < a.toolTier) missing.push(`a ${toolSets[skillInfo[skill].tool][a.toolTier - 1]!.name}${skill === 'mine' && a.toolTier === 5 ? ' or better' : ''}`);
  return missing.length ? missing.join(' + ') : null;
}

/** The area to use: the remembered one, or the best open one below it if it's locked now (tool changed). */
export function currentArea(p: SkillSource, skill: SkillId): number {
  for (let t = Math.min(5, Math.max(1, p.areas?.[skill] ?? 1)); t > 1; t--) if (!areaLock(p, skill, t)) return t;
  return 1;
}

/** Areas newly reached by skill level between two XP totals (the tool may still be missing). */
export function areasReached(skill: SkillId, beforeXp: number, afterXp: number): Area[] {
  const from = skillLevel(beforeXp);
  const to = skillLevel(afterXp);
  return areas[skill].filter((a) => a.level > from && a.level <= to);
}

/** Tool wear in an area: the base wear × the area's multiplier, rounded up or down at random so it averages out. */
export function areaWear(base: number, tier: number, skill: SkillId, rng: Rng = defaultRng): number {
  const exact = base * areaOf(skill, tier).wear;
  const whole = Math.floor(exact);
  return whole + (chance(exact - whole, rng) ? 1 : 0);
}
