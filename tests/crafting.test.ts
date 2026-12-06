import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/logger', () => ({ logError: vi.fn(), logInfo: vi.fn(), logNotice: vi.fn() }));

import { useTestDatabase } from './helpers/db';
import * as eco from '../src/services/economy';
import { User } from '../src/models/User';
import { items, getItem } from '../src/content/items';
import { basics } from '../src/content/shop';
import { getCosmetic } from '../src/content/cosmetics';
import { pickaxes, rods, shovels, weapons } from '../src/content/tools';
import { getRecipe, recipes, TOOL_COIN_SHARE } from '../src/content/crafting';
import { GATHER_PAY, materialId } from '../src/content/materials';
import { expectedMaterialValue, rollMaterials } from '../src/game/materials';
import { hourly, scenarios } from '../src/game/balance';
import { craft } from '../src/services/crafting';
import { render } from '../src/ui/screens';
import type { Profile } from '../src/services/economy';

const ID = (n: number) => `7000000000000000${String(n).padStart(2, '0')}`;

describe('materials and recipes', () => {
  it('8 materials × 3 grades, sellable for little', () => {
    const mats = items.filter((i) => i.type === 'resource');
    expect(mats).toHaveLength(24);
    expect(getItem('mat_ore')!.sellPrice).toBe(5);
    expect(getItem('mat_ore_f')!.sellPrice).toBe(20);
    expect(getItem('mat_ore_x')!.sellPrice).toBe(80);
    expect(mats.every((m) => m.tradable)).toBe(true);
  });

  it('drops 1–2 of the activity\'s materials, graded by area', () => {
    const at = (x: number) => ({ next: () => x });
    expect(rollMaterials('mine', 1, at(0.99))).toEqual({ mat_crystal: 1 });
    let flawless = 0;
    let fineInArea1 = 0;
    for (let i = 0; i < 2_000; i++) {
      for (const id of Object.keys(rollMaterials('fish', 5))) if (id.endsWith('_x')) flawless++;
      for (const id of Object.keys(rollMaterials('fish', 1))) if (!['mat_scales', 'mat_shells'].includes(id)) fineInArea1++;
    }
    expect(flawless).toBeGreaterThan(300);
    expect(fineInArea1).toBe(0);
    expect(expectedMaterialValue(1)).toBeCloseTo(6.5, 1);
  });

  it('every bought tool has a recipe at 80% of its price; consumables are cheaper than the shop and never resell for a profit', () => {
    for (const t of [...pickaxes, ...rods, ...weapons, ...shovels]) {
      const r = getRecipe(t.id);
      if (t.cost === 0) expect(r).toBeUndefined();
      else expect(r!.coins).toBe(Math.round(t.cost * TOOL_COIN_SHARE));
    }
    for (const r of recipes) for (const id of Object.keys(r.needs)) expect(getItem(id)?.type, `${r.id}: ${id}`).toBe('resource');
    for (const r of recipes.filter((x) => x.kind === 'consumable')) {
      const shop = basics.find((b) => b.id === r.output)!;
      expect(r.coins).toBeLessThan(shop.price);
      expect(getItem(r.output)!.sellPrice).toBeLessThan(r.coins);
    }
    for (const r of recipes.filter((x) => x.kind === 'cosmetic')) expect(getCosmetic(r.output)?.exclusive).toBe('crafted');
  });

  it('income: gathering pays 94% (96% before adventures), materials stay under 2% of gross, and wear stays within 10–15% late', () => {
    expect(GATHER_PAY).toBe(0.94);
    const late = hourly(scenarios[3]!);
    const perHour = (seconds: number) => 3600 / seconds;
    const matShare = (expectedMaterialValue(5) * (perHour(180) * 0.8 + perHour(240) * 0.75 + perHour(300) * 2)) / late.gross;
    expect(matShare).toBeLessThan(0.02);
    expect(late.wear / late.gross).toBeLessThanOrEqual(0.15);
  });

  it('the craft screens render within Discord limits', () => {
    const p = { _id: '1', wallet: 50_000, bank: 0, account: { xp: 0, level: 10, prestige: 0 }, inventory: { mat_ore: 12 }, tools: { pickaxe: { id: 'pick_wood', durability: 10 } }, cosmetics: { owned: [] } } as unknown as Profile;
    const ctx = { owner: '1', origin: 'c' as const, profile: p, userName: 'Oct' };
    for (const path of ['craft.tools', 'craft.items', 'craft.looks', 'craft.r.pick_stone.tools', 'craft.r.luck_potion.items', 'craft.r.title_master_crafter.looks']) {
      const out = render(path, ctx);
      expect(out.embeds[0]!.toJSON().description!.length, path).toBeLessThan(4096);
      expect(out.components.length).toBeLessThanOrEqual(5);
    }
    expect(render('craft.tools', ctx).embeds[0]!.toJSON().description).toMatch(/Stone Pickaxe/);
  });
});

describe('crafting (database)', () => {
  useTestDatabase();

  it('a consumable uses coins and materials and gives the item', async () => {
    await eco.loadProfile(ID(1));
    await User.updateOne({ _id: ID(1) }, { $set: { wallet: 20_000, 'inventory.mat_shells': 25, 'inventory.mat_crystal': 12 } });
    await craft(ID(1), 'luck_potion', 2);
    const u = (await User.findById(ID(1)).lean())!;
    const inv = u.inventory as unknown as Record<string, number>;
    expect(u.wallet).toBe(20_000 - 16_800);
    expect(inv.luck_potion).toBe(2);
    expect(inv.mat_shells).toBe(5);
    expect(inv.mat_crystal).toBe(2);
    await expect(craft(ID(1), 'luck_potion', 1)).rejects.toThrow(/Not enough materials/);
  });

  it('a tool: only the next tier, and it replaces the equipped one', async () => {
    await eco.loadProfile(ID(2));
    await User.updateOne({ _id: ID(2) }, { $set: { wallet: 100_000, 'tools.pickaxe': { id: 'pick_wood', durability: 3 }, [`inventory.${materialId('ore')}`]: 40, [`inventory.${materialId('crystal')}`]: 20 } });
    await expect(craft(ID(2), 'pick_iron')).rejects.toThrow(/first/);
    await craft(ID(2), 'pick_stone');
    const u = (await User.findById(ID(2)).lean())!;
    expect(u.tools?.pickaxe?.id).toBe('pick_stone');
    expect(u.tools?.pickaxe?.durability).toBe(pickaxes[1]!.durability);
    expect(u.wallet).toBe(100_000 - pickaxes[1]!.cost * 0.8);
  });

  it('a craft-only cosmetic, once', async () => {
    await eco.loadProfile(ID(3));
    await User.updateOne({ _id: ID(3) }, { $set: { wallet: 200_000, 'inventory.mat_crystal_x': 40 } });
    await craft(ID(3), 'frame_crystal');
    expect((await eco.getProfile(ID(3))).cosmetics?.owned).toContain('frame_crystal');
    await expect(craft(ID(3), 'frame_crystal')).rejects.toThrow(/already have/);
  });
});
