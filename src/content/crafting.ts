import { materialId, type Grade, type MaterialId } from './materials';
import { pickaxes, rods, shovels, weapons, type Tool, type ToolSlot } from './tools';

/**
 * /craft recipes (docs/ECONOMY-REWORK.md 2.2; approved 2026-12-06). Tools cost 80% of their shop price
 * plus materials (shop buying stays as it is); consumables about 70% plus materials; four cosmetics are
 * craft-only. Crafting a tool follows the shop's rules: the next tier only, at the adventurer level it needs.
 */
export type RecipeKind = 'tool' | 'consumable' | 'cosmetic';

export interface Recipe {
  id: string;
  kind: RecipeKind;
  /** Tool id, item id or cosmetic id. */
  output: string;
  coins: number;
  /** Material item id → quantity. */
  needs: Record<string, number>;
  slot?: ToolSlot;
  /** Learned by finishing this townsperson's errands (content/townsfolk.ts); hidden until then. */
  learnedFrom?: 'marlo' | 'grit' | 'wren' | 'sable';
}

export const TOOL_COIN_SHARE = 0.8;

/** Each tool family's main, second and other-activity material. */
const family: Record<ToolSlot, [MaterialId, MaterialId, MaterialId]> = {
  pickaxe: ['ore', 'crystal', 'wood'],
  rod: ['scales', 'shells', 'wood'],
  weapon: ['hide', 'bone', 'ore'],
  shovel: ['wood', 'clay', 'ore'],
};

type Need = [MaterialId | 0 | 1 | 2, Grade, number];
/** Materials by tool tier (1–5; pickaxes 6 and 7 are the Drill and Excavator). 0/1/2 = main/second/other. */
const tierNeeds: Record<number, Need[]> = {
  1: [[0, 'common', 10]],
  2: [[0, 'common', 20], [1, 'common', 10]],
  3: [[0, 'common', 30], [0, 'fine', 15], [1, 'common', 10], [2, 'common', 10]],
  4: [[0, 'fine', 30], [1, 'fine', 15], [2, 'fine', 10]],
  5: [[0, 'flawless', 30], [1, 'flawless', 10], [2, 'fine', 15]],
  6: [[0, 'flawless', 50], [1, 'flawless', 20], [2, 'flawless', 20]],
  7: [[0, 'flawless', 80], [1, 'flawless', 30], [2, 'flawless', 30]],
};

function toolRecipe(slot: ToolSlot, tool: Tool, tier: number): Recipe {
  const needs: Record<string, number> = {};
  for (const [which, grade, qty] of tierNeeds[tier]!) {
    const m = typeof which === 'number' ? family[slot][which]! : which;
    const id = materialId(m, grade);
    needs[id] = (needs[id] ?? 0) + qty;
  }
  return { id: tool.id, kind: 'tool', output: tool.id, coins: Math.round(tool.cost * TOOL_COIN_SHARE), needs, slot };
}

const toolRecipes: Recipe[] = ([['pickaxe', pickaxes], ['rod', rods], ['weapon', weapons], ['shovel', shovels]] as const).flatMap(
  ([slot, list]) => list.map((t, i) => ({ t, tier: i + 1 })).filter(({ t }) => t.cost > 0).map(({ t, tier }) => toolRecipe(slot, t, tier)),
);

const m = (mat: MaterialId, grade: Grade = 'common') => materialId(mat, grade);

const consumableRecipes: Recipe[] = [
  { id: 'padlock', kind: 'consumable', output: 'padlock', coins: 2_800, needs: { [m('ore')]: 10, [m('wood')]: 5 } },
  { id: 'xp_boost', kind: 'consumable', output: 'xp_boost', coins: 5_600, needs: { [m('bone')]: 10, [m('crystal')]: 5 } },
  { id: 'luck_potion', kind: 'consumable', output: 'luck_potion', coins: 8_400, needs: { [m('shells')]: 10, [m('crystal')]: 5 } },
  { id: 'streak_freeze', kind: 'consumable', output: 'streak_freeze', coins: 10_500, needs: { [m('shells', 'fine')]: 5, [m('crystal', 'fine')]: 5 } },
  { id: 'coin_boost', kind: 'consumable', output: 'coin_boost', coins: 14_000, needs: { [m('ore')]: 10, [m('scales')]: 10, [m('hide', 'fine')]: 5 } },
];

const cosmeticRecipes: Recipe[] = [
  { id: 'theme_forgefire', kind: 'cosmetic', output: 'theme_forgefire', coins: 50_000, needs: { [m('ore', 'fine')]: 20, [m('clay', 'fine')]: 20 } },
  { id: 'bg_abyssal', kind: 'cosmetic', output: 'bg_abyssal', coins: 80_000, needs: { [m('scales', 'flawless')]: 15, [m('shells', 'flawless')]: 15 } },
  { id: 'frame_crystal', kind: 'cosmetic', output: 'frame_crystal', coins: 80_000, needs: { [m('crystal', 'flawless')]: 20 } },
  { id: 'title_master_crafter', kind: 'cosmetic', output: 'title_master_crafter', coins: 100_000, needs: { [m('ore', 'flawless')]: 10, [m('scales', 'flawless')]: 10, [m('hide', 'flawless')]: 10, [m('wood', 'flawless')]: 10 } },
  // Taught by the townsfolk (RPG Phase 1): coin sinks, like the four above
  { id: 'bg_tidewater', kind: 'cosmetic', output: 'bg_tidewater', coins: 60_000, needs: { [m('scales', 'fine')]: 15, [m('shells', 'fine')]: 15 }, learnedFrom: 'marlo' },
  { id: 'frame_lantern', kind: 'cosmetic', output: 'frame_lantern', coins: 60_000, needs: { [m('ore', 'fine')]: 20, [m('crystal', 'fine')]: 10 }, learnedFrom: 'grit' },
  { id: 'frame_feathered', kind: 'cosmetic', output: 'frame_feathered', coins: 60_000, needs: { [m('hide', 'fine')]: 15, [m('bone', 'fine')]: 15 }, learnedFrom: 'wren' },
  { id: 'theme_velvet', kind: 'cosmetic', output: 'theme_velvet', coins: 60_000, needs: { [m('crystal', 'flawless')]: 10 }, learnedFrom: 'sable' },
];

export const recipes: readonly Recipe[] = [...toolRecipes, ...consumableRecipes, ...cosmeticRecipes];
export const getRecipe = (id: string): Recipe | undefined => recipes.find((r) => r.id === id);
