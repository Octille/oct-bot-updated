import { GRADES, gradeInfo, gradeOdds, materialDrops, materialId, skillMaterials, type Grade } from '../content/materials';
import type { SkillId } from '../content/skills';
import { getItem, itemLabel } from '../content/items';
import { chance, defaultRng, pick, weighted, type Rng } from '../lib/rng';

/** Materials from one successful action: 1–2 of the activity's two kinds, graded by the area. */
export function rollMaterials(skill: SkillId, area: number, rng: Rng = defaultRng): Record<string, number> {
  const out: Record<string, number> = {};
  const count = materialDrops.base + (chance(materialDrops.extraChance, rng) ? 1 : 0);
  const odds = gradeOdds[Math.min(5, Math.max(1, area))]!;
  for (let i = 0; i < count; i++) {
    const grade = weighted(GRADES, (g: Grade) => odds[g], rng);
    const id = materialId(pick(skillMaterials[skill], rng), grade);
    out[id] = (out[id] ?? 0) + 1;
  }
  return out;
}

/** Average sell value of the materials from one successful action in an area. For BALANCE.md. */
export function expectedMaterialValue(area: number): number {
  const odds = gradeOdds[Math.min(5, Math.max(1, area))]!;
  const perMaterial = GRADES.reduce((s, g) => s + (odds[g] / 100) * gradeInfo[g].price, 0);
  return perMaterial * (materialDrops.base + materialDrops.extraChance);
}

/** "Materials: 1× Ore, 1× Fine Crystal" (null if none). */
export function materialsLine(mats: Record<string, number>): string | null {
  const parts = Object.entries(mats).map(([id, q]) => itemLabel(id, q));
  return parts.length ? `-# Materials: ${parts.join(', ')}` : null;
}

export const isMaterial = (id: string): boolean => getItem(id)?.type === 'resource';
