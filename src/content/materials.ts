import type { SkillId } from './skills';
import type { Rarity } from './rarity';

/**
 * Crafting materials (docs/ECONOMY-REWORK.md 2.2, phase 2 step 3; approved 2026-12-06). Every gathering
 * action that succeeds drops 1–2 of its activity's two materials; the area sets the grade. Materials sell
 * for little (the doc's "≈5% of the coins they replace"): their use is /craft (content/crafting.ts).
 * Gathering coin payouts are 4% lower to make room for them (BALANCE.md).
 */
export type MaterialId = 'ore' | 'crystal' | 'scales' | 'shells' | 'hide' | 'bone' | 'clay' | 'wood';
export type Grade = 'common' | 'fine' | 'flawless';
export const GRADES: readonly Grade[] = ['common', 'fine', 'flawless'];

export const materialInfo: Record<MaterialId, { name: string; emoji: string; skill: SkillId; blurb: string }> = {
  ore: { name: 'Ore', emoji: '🪨', skill: 'mine', blurb: 'Raw metal ore, ready for the forge.' },
  crystal: { name: 'Crystal', emoji: '💠', skill: 'mine', blurb: 'Clear crystal from the mine walls.' },
  scales: { name: 'Scales', emoji: '🐟', skill: 'fish', blurb: 'Tough, shiny fish scales.' },
  shells: { name: 'Shells', emoji: '🐚', skill: 'fish', blurb: 'Shells from the bottom of the water.' },
  hide: { name: 'Hide', emoji: '🟫', skill: 'hunt', blurb: 'Tanned hide from the hunt.' },
  bone: { name: 'Bone', emoji: '🦴', skill: 'hunt', blurb: 'Strong, light bone.' },
  clay: { name: 'Clay', emoji: '🧱', skill: 'dig', blurb: 'Wet clay from deep in the ground.' },
  wood: { name: 'Wood', emoji: '🪵', skill: 'dig', blurb: 'Old, hard wood dug out of the earth.' },
};

/** Each activity's two materials. */
export const skillMaterials: Record<SkillId, [MaterialId, MaterialId]> = {
  mine: ['ore', 'crystal'], fish: ['scales', 'shells'], hunt: ['hide', 'bone'], dig: ['clay', 'wood'],
};

/** Grade frames (scripts/icons/itemArt.ts) and sell prices. */
export const gradeInfo: Record<Grade, { label: string; rarity: Rarity; price: number; suffix: string }> = {
  common: { label: '', rarity: 'common', price: 5, suffix: '' },
  fine: { label: 'Fine', rarity: 'uncommon', price: 20, suffix: '_f' },
  flawless: { label: 'Flawless', rarity: 'epic', price: 80, suffix: '_x' },
};

/** Item id of a material at a grade: `mat_ore`, `mat_ore_f`, `mat_ore_x`. */
export const materialId = (m: MaterialId, g: Grade = 'common'): string => `mat_${m}${gradeInfo[g].suffix}`;

/** Grade odds by area tier (content/skills.ts), in percent. */
export const gradeOdds: Record<number, Record<Grade, number>> = {
  1: { common: 100, fine: 0, flawless: 0 },
  2: { common: 85, fine: 15, flawless: 0 },
  3: { common: 60, fine: 35, flawless: 5 },
  4: { common: 40, fine: 45, flawless: 15 },
  5: { common: 25, fine: 45, flawless: 30 },
};

/** Materials per successful action: 1, and a 30% chance of a second. */
export const materialDrops = { base: 1, extraChance: 0.3 } as const;

/** Gathering coin payouts (mine, fish, hunt, dig) are trimmed by this to make room for materials. */
export const GATHER_PAY = 0.94;

export const MATERIALS = Object.keys(materialInfo) as MaterialId[];
