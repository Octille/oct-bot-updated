import { areas, skillInfo, type SkillId } from '../content/skills';
import { areaLock, areaOf, areasReached, levelOf, levelProgress, skillLevel, skillXpOf, type SkillSource } from '../game/skills';
import { UserError } from '../lib/errors';
import { User } from '../models/User';
import { noteUse } from './commandStats';

/**
 * Skills and areas at runtime (content/skills.ts). Commands call `resolveArea` before an action (it
 * remembers an `area:` pick) and `skillLines` after it (XP line, level-ups and what they unlocked).
 */

/** The area for this action. `requested` is the `area:` option (a tier); it's remembered when it's open. */
export async function resolveArea(userId: string, p: SkillSource, skill: SkillId, requested: string | null): Promise<number> {
  if (requested) {
    const tier = Number(requested) || areas[skill].findIndex((a) => a.name.toLowerCase() === requested.toLowerCase()) + 1;
    if (tier < 1 || tier > 5) throw new UserError("I don't know that area. Pick one from the list.");
    const lock = areaLock(p, skill, tier);
    const a = areaOf(skill, tier);
    if (lock) throw new UserError(`${a.emoji} **${a.name}** is locked: it needs ${lock}.`);
    if ((p.areas?.[skill] ?? 1) !== tier) await User.updateOne({ _id: userId }, { $set: { [`areas.${skill}`]: tier } });
    return tier;
  }
  for (let t = Math.min(5, Math.max(1, p.areas?.[skill] ?? 1)); t > 1; t--) if (!areaLock(p, skill, t)) return t;
  return 1;
}

/** Autocomplete for `area:`: every area, open ones first, locked ones with what they need. */
export function areaChoices(p: SkillSource, skill: SkillId, typed: string): { name: string; value: string }[] {
  const q = typed.toLowerCase();
  return areas[skill]
    .filter((a) => a.name.toLowerCase().includes(q))
    .map((a) => {
      const lock = areaLock(p, skill, a.tier);
      return { name: lock ? `🔒 ${a.name}: needs ${lock}` : `${a.emoji} ${a.name}${(p.areas?.[skill] ?? 1) === a.tier ? ' (current)' : ''}`.slice(0, 100), value: String(a.tier) };
    });
}

/**
 * The lines for an action's skill XP: a small "Fishing 12 · +30 XP" line, and on level-ups the new level
 * and any areas it unlocked. Counts level-ups, area unlocks and area use (numbers only).
 */
export function skillLines(p: SkillSource, skill: SkillId, gained: number, area: number, userId: string, guildId?: string | null): string[] {
  const before = skillXpOf(p, skill);
  const after = before + gained;
  const info = skillInfo[skill];
  noteUse(`area.${skill}.${area}`, { userId, guildId });
  const from = skillLevel(before);
  const { level, into, needed } = levelProgress(after);
  const lines: string[] = [];
  if (level > from) {
    for (let n = from; n < level; n++) noteUse('skill.level', { userId, guildId });
    lines.push(`🎉 **${info.name} ${level}!**`);
    for (const a of areasReached(skill, before, after)) {
      noteUse('area.unlock', { userId, guildId });
      const lock = areaLock({ ...p, skills: { ...p.skills, [skill]: after } }, skill, a.tier);
      lines.push(lock
        ? `${a.emoji} **${a.name}** is open to you once you have ${lock}.`
        : `${a.emoji} **Unlocked: ${a.name}!** Go there with \`/${skill} area:${a.name}\`.`);
    }
  }
  lines.push(`-# ${info.emoji} ${info.name} ${level}${needed ? ` · ${into.toLocaleString('en-US')}/${needed.toLocaleString('en-US')} XP` : ' (max)'} · +${gained} XP · ${areaOf(skill, area).emoji} ${areaOf(skill, area).name}`);
  return lines;
}

export { levelOf };
