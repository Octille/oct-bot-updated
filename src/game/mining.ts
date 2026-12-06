import { allGems, caveIn as caveInConfig, mineBase, ores, tunnels, type Ore, type Tunnel } from '../content/mining';
import { getItem } from '../content/items';
import { rarities } from '../content/rarity';
import { chance, defaultRng, randInt, shuffle, weighted, type Rng } from '../lib/rng';

/** Three different tunnels to choose from. */
export function rollTunnels(rng: Rng = defaultRng): Tunnel[] {
  return shuffle(tunnels, rng).slice(0, 3);
}

export interface MineResult {
  ore: Ore;
  coins: number;
  caveIn: boolean;
  gemId: string | null;
  durabilityUsed: number;
}

/**
 * The gems an area can give: the Quarry's plus the area's own, with the area's rarity luck moving
 * weight towards the rarer ones (content/skills.ts).
 */
export function gemPool(area = 1, luck = 0): { itemId: string; weight: number }[] {
  return allGems.filter((g) => g.area === 1 || g.area === area).map((g) => {
    const rarity = getItem(g.itemId)?.rarity ?? 'common';
    const rare = rarities.indexOf(rarity) >= rarities.indexOf('rare');
    return { itemId: g.itemId, weight: g.weight * (rare ? 1 + luck * 0.35 : 1) };
  });
}

export function resolveMine(tunnel: Tunnel, toolMult: number, incomeMult: number, rng: Rng = defaultRng, gemMult = 1, area = 1, areaLuck = 0): MineResult {
  const ore = weighted(ores, (o) => o.weight, rng);
  const base = randInt(mineBase.min, mineBase.max, rng);
  const collapsed = chance(tunnel.caveIn, rng);
  const haul = base * toolMult * ore.mult * tunnel.haul * incomeMult;
  const coins = Math.max(1, Math.round(collapsed ? haul * caveInConfig.haulKept : haul));
  const gemId = !collapsed && chance(tunnel.gem * gemMult, rng) ? weighted(gemPool(area, areaLuck), (g) => g.weight, rng).itemId : null;
  return { ore, coins, caveIn: collapsed, gemId, durabilityUsed: 1 + (collapsed ? caveInConfig.extraDurability : 0) };
}

/** Average coins per /mine for a tool, assuming the player picks tunnels at random. For BALANCE.md. */
export function expectedMineCoins(toolMult: number): number {
  const baseAvg = (mineBase.min + mineBase.max) / 2;
  const totalWeight = ores.reduce((s, o) => s + o.weight, 0);
  const oreAvg = ores.reduce((s, o) => s + (o.weight / totalWeight) * o.mult, 0);
  const tunnelAvg = tunnels.reduce((s, t) => s + (t.caveIn * caveInConfig.haulKept + (1 - t.caveIn)) * t.haul, 0) / tunnels.length;
  return baseAvg * toolMult * oreAvg * tunnelAvg;
}

export function expectedGemChance(): number {
  return tunnels.reduce((s, t) => s + (1 - t.caveIn) * t.gem, 0) / tunnels.length;
}
