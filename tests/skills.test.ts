import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/logger', () => ({ logError: vi.fn(), logInfo: vi.fn(), logNotice: vi.fn() }));

import { useTestDatabase } from './helpers/db';
import * as eco from '../src/services/economy';
import { User } from '../src/models/User';
import { areas, SKILLS, totalXpForSkillLevel } from '../src/content/skills';
import { fishSpecies } from '../src/content/fishing';
import { animals } from '../src/content/hunting';
import { treasures } from '../src/content/digging';
import { rarities } from '../src/content/rarity';
import { areaLock, areasReached, currentArea, skillLevel, toolTier, xpForAction } from '../src/game/skills';
import { inArea, rollCatch } from '../src/game/fishing';
import { gemPool } from '../src/game/mining';
import { hourly, scenarios } from '../src/game/balance';
import { resolveArea, skillLines } from '../src/services/skills';
import { computeSkillsSeed, seedXp } from '../src/services/skillsBackfill';
import { getItem } from '../src/content/items';

const ID = (n: number) => `6000000000000000${String(n).padStart(2, '0')}`;
const withRod = (rod: string, xp = 0) => ({ skills: { fish: xp }, tools: { rod: { id: rod } } });

describe('skills', () => {
  it('the curve: 25 × (n − 1)² total XP, levels 1–50', () => {
    expect(totalXpForSkillLevel(10)).toBe(2_025);
    expect(totalXpForSkillLevel(25)).toBe(14_400);
    expect(skillLevel(0)).toBe(1);
    expect(skillLevel(2_024)).toBe(9);
    expect(skillLevel(2_025)).toBe(10);
    expect(skillLevel(10_000_000)).toBe(50);
  });

  it('XP per action: ~600 an hour per skill, more for rare finds, a third for a miss', () => {
    expect(xpForAction('fish', 'common')).toBe(30);
    expect(xpForAction('fish', 'rare')).toBe(45);
    expect(xpForAction('fish', 'mythic')).toBe(75);
    expect(xpForAction('fish', 'common', false)).toBe(10);
    // Per hour on cooldown (fish 3 min, hunt 4, mine and dig 5)
    expect(xpForAction('fish', 'common') * 20).toBe(600);
    expect(xpForAction('hunt', 'common') * 15).toBe(600);
    expect(xpForAction('mine', null) * 12).toBe(600);
    expect(xpForAction('dig', 'common') * 12).toBe(600);
  });

  it('areas need the skill level and the tool tier', () => {
    expect(areaLock(withRod('rod_old'), 'fish', 1)).toBeNull();
    expect(areaLock(withRod('rod_carbon'), 'fish', 2)).toMatch(/Fishing 10/);
    expect(areaLock(withRod('rod_old', totalXpForSkillLevel(10)), 'fish', 2)).toMatch(/Fiberglass Rod/);
    expect(areaLock(withRod('rod_fiberglass', totalXpForSkillLevel(10)), 'fish', 2)).toBeNull();
    // Pickaxes above Diamond count as tier 5
    expect(toolTier({ tools: { pickaxe: { id: 'pick_excavator' } } }, 'mine')).toBe(5);
    // A remembered area that's locked now (tool changed) falls back to the best open one
    expect(currentArea({ ...withRod('rod_fiberglass', totalXpForSkillLevel(30)), areas: { fish: 4 } }, 'fish')).toBe(2);
    expect(areasReached('fish', totalXpForSkillLevel(9), totalXpForSkillLevel(10)).map((a) => a.name)).toEqual(['River']);
  });

  it('each area has its own finds on top of the first area\'s, and every rarity can still be found', () => {
    for (const [list, name] of [[fishSpecies, 'fish'], [animals, 'hunt'], [treasures, 'dig']] as const) {
      for (let a = 1; a <= 5; a++) {
        const pool = inArea(list as readonly { area?: number; rarity: string }[], a);
        for (const r of rarities) expect(pool.some((x) => x.rarity === r), `${name} area ${a} ${r}`).toBe(true);
        if (a > 1) expect(pool.some((x) => x.area === a), `${name} area ${a}`).toBe(true);
      }
    }
    expect(inArea(fishSpecies, 1).every((f) => (f.area ?? 1) === 1)).toBe(true);
    const river = new Set(fishSpecies.filter((f) => f.area === 2).map((f) => f.id));
    let found = false;
    for (let i = 0; i < 2_000 && !found; i++) found = river.has(rollCatch(3, 1, undefined, 2).species.id);
    expect(found).toBe(true);
    expect(gemPool(5).some((g) => g.itemId === 'gem_octeye')).toBe(true);
    expect(gemPool(1).some((g) => g.itemId === 'gem_octeye')).toBe(false);
    for (let a = 1; a <= 5; a++) for (const g of gemPool(a)) expect(getItem(g.itemId), g.itemId).toBeTruthy();
    for (const k of SKILLS) expect(areas[k]).toHaveLength(5);
  });

  it('income guard: with areas, gross per hour stays within +5% of before at every stage (BALANCE.md)', () => {
    for (const s of scenarios) {
      const withAreas = hourly(s);
      const before = hourly(s, { noAreas: true });
      expect(withAreas.gross / before.gross, s.name).toBeLessThanOrEqual(1.05);
      expect(withAreas.gross / before.gross, s.name).toBeGreaterThanOrEqual(1);
      expect(withAreas.net / before.net, s.name).toBeLessThanOrEqual(1.05);
    }
  });

  it('starting levels: one past action = one action now, capped at level 25', () => {
    expect(seedXp({ fishCaught: 10 }, 'fish')).toBe(300);
    expect(seedXp({ mined: 100_000 }, 'mine')).toBe(totalXpForSkillLevel(25));
    expect(seedXp(undefined, 'dig')).toBe(0);
  });

  it('level-up lines say what unlocked', () => {
    const lines = skillLines(withRod('rod_fiberglass', totalXpForSkillLevel(10) - 10), 'fish', 30, 1, ID(9));
    expect(lines.join('\n')).toMatch(/Fishing 10!/);
    expect(lines.join('\n')).toMatch(/Unlocked: River/);
    const locked = skillLines(withRod('rod_old', totalXpForSkillLevel(10) - 10), 'fish', 30, 1, ID(9));
    expect(locked.join('\n')).toMatch(/River\*\* is open to you once you have a Fiberglass Rod/);
  });
});

describe('skills (database)', () => {
  useTestDatabase();

  it('an area pick is remembered; a locked one is refused', async () => {
    await eco.loadProfile(ID(1));
    await User.updateOne({ _id: ID(1) }, { $set: { 'skills.fish': totalXpForSkillLevel(12), 'tools.rod': { id: 'rod_fiberglass', durability: 10 } } });
    const p = await eco.getProfile(ID(1));
    await expect(resolveArea(ID(1), p, 'fish', '3')).rejects.toThrow(/Reef\*\* is locked/);
    expect(await resolveArea(ID(1), p, 'fish', '2')).toBe(2);
    const again = await eco.getProfile(ID(1));
    expect(again.areas?.fish).toBe(2);
    expect(await resolveArea(ID(1), again, 'fish', null)).toBe(2);
  });

  it('the seed only raises XP', async () => {
    await eco.loadProfile(ID(2));
    await User.updateOne({ _id: ID(2) }, { $set: { 'stats.fishCaught': 5, 'skills.fish': 1_000 } });
    const { writes } = await computeSkillsSeed();
    expect(writes.find((w) => w._id === ID(2))).toBeUndefined();
  });
});
