import { describe, expect, it, afterEach } from 'vitest';
import { StringSelectMenuBuilder } from 'discord.js';
import '../src/framework/registry';
import { useTestDatabase } from './helpers/db';
import * as eco from '../src/services/economy';
import { User } from '../src/models/User';
import { adventureRules, cameos, guideOf, scenes } from '../src/content/adventures';
import { cooldowns, moreCooldowns } from '../src/content/earning';
import { totalXpForLevel } from '../src/content/levels';
import type { SkillId } from '../src/content/skills';
import { bestRunValue, expectedRunValue, planRun, resolveChoice, stepsFor } from '../src/game/adventure';
import { hourly, scenarios } from '../src/game/balance';
import { rows as incomeRows } from '../src/game/income';
import { seededRng } from '../src/lib/rng';
import { activeRun, choose, resetRunsForTest, startRun, type Run } from '../src/services/adventures';
import { pickerView, shareView, stepView, summaryView, timedOutView } from '../src/ui/adventureRun';
import { ROW_MAX, type Row } from '../src/ui/kit';
import { voiceOf } from '../src/content/townsfolk';
import type { Profile } from '../src/services/economy';
import { inventoryOf } from '../src/services/items';

const SKILLS: SkillId[] = ['fish', 'mine', 'hunt', 'dig'];
const ID = (n: number) => `8200000000000000${String(n).padStart(2, '0')}`;
const perHour = (s: SkillId) => 3600 / ({ fish: cooldowns.fish, mine: cooldowns.mine, hunt: moreCooldowns.hunt, dig: moreCooldowns.dig }[s]);

function expectValidRows(components: Row[], where: string): void {
  expect(components.length, where).toBeLessThanOrEqual(5);
  const ids = components.flatMap((r) => r.components.map((c) => (c.toJSON() as { custom_id?: string }).custom_id).filter(Boolean));
  expect(new Set(ids).size, `${where}: duplicate custom ids ${ids.join(' ')}`).toBe(ids.length);
  for (const [i, r] of components.entries()) {
    expect(r.components.length, `${where} row ${i}`).toBeGreaterThanOrEqual(1);
    expect(r.components.length, `${where} row ${i}`).toBeLessThanOrEqual(ROW_MAX);
    if (r.components.some((c) => c instanceof StringSelectMenuBuilder)) expect(r.components.length).toBe(1);
  }
}
const text = (p: { embeds: { toJSON(): unknown }[] }) => JSON.stringify(p.embeds.map((e) => e.toJSON()));

describe('adventure balance', () => {
  it('a run never beats an hour of the activity: 2 runs an hour (best play) < the activity per hour, at every stage', () => {
    for (const s of scenarios.filter((x) => x.area)) {
      const h = hourly(s) as unknown as Record<SkillId, number>;
      for (const skill of SKILLS) {
        const best = bestRunValue(skill, s.area!) * (3600 / adventureRules.cooldown);
        expect(best, `${s.name} ${skill}`).toBeLessThan(h[skill]);
        // and a run is worth about one action of the activity (early Wilds runs are the highest, about 1.7 cheap hunts)
        expect(expectedRunValue(skill, s.area!), `${s.name} ${skill} per action`).toBeLessThan(2 * h[skill] / perHour(skill));
      }
    }
  });

  it('adventures are at most 2% of daily income at every stage, and the late-game guard holds', () => {
    for (const r of incomeRows()) {
      expect(r.sources.adventures / r.total, r.name).toBeLessThanOrEqual(0.02);
      if (r.level >= 15) expect(r.over, r.name).toBeLessThan(0.32);
    }
  });

  it('Safe always pays, Risky finds about 30% of the time, the trick always finds (Caves: gem or an ore pocket)', () => {
    const rng = seededRng(7);
    let finds = 0;
    for (let i = 0; i < 2000; i++) if (resolveChoice('fish', 3, 'risky', rng).find) finds++;
    expect(finds / 2000).toBeGreaterThan(0.26);
    expect(finds / 2000).toBeLessThan(0.34);
    for (let i = 0; i < 200; i++) {
      const safe = resolveChoice('dig', 2, 'safe', rng);
      expect(safe.coins).toBe(40);
      expect(Object.keys(safe.items).length).toBeGreaterThan(0);
      const trick = resolveChoice('hunt', 4, 'trick', rng);
      expect(trick.find).not.toBeNull();
      const caves = resolveChoice('mine', 3, 'trick', rng);
      expect(caves.failed).toBe(false);
      expect(Object.keys(caves.items).length).toBeGreaterThan(0);
    }
  });
});

describe('adventure content and screens', () => {
  it('20 scenes (5 a region, 2 with a trick), 5 cameos; the guide never cameos in their own region', () => {
    for (const s of SKILLS) {
      expect(scenes[s]).toHaveLength(5);
      expect(scenes[s].filter((x) => x.trick)).toHaveLength(2);
      for (let seed = 0; seed < 400; seed++) {
        const plan = planRun(s, 5, seededRng(seed));
        if (plan.cameo) expect(plan.cameo.npc).not.toBe(guideOf[s]);
        expect(new Set(plan.scenes).size).toBe(plan.scenes.length);
        // the trick is offered at most once a run
        expect(plan.trickAt === null || scenes[s][plan.scenes[plan.trickAt]!]!.trick).toBeTruthy();
      }
    }
    expect(cameos.map((c) => c.npc).sort()).toEqual(['grit', 'marlo', 'oct', 'sable', 'wren']);
    expect(guideOf).toEqual({ fish: 'marlo', mine: 'grit', hunt: 'wren', dig: 'sable' });
    // Sable has the Ruins' story voice too
    expect(voiceOf.dig).toBe('sable');
  });

  it('every scene, every cameo and every end screen render within Discord\'s limits', () => {
    const p = { _id: ID(9), book: { found: [], wish: [] }, account: { xp: 99_999 }, tools: {} } as unknown as Profile;
    for (const s of SKILLS) {
      for (let i = 0; i < 5; i++) {
        for (const cameo of [null, ...cameos.filter((c) => c.npc !== guideOf[s])]) {
          const run: Run = {
            id: 'abcd1234', userId: ID(9), guildId: null, skill: s, tier: 3,
            plan: { scenes: [i, (i + 1) % 5, (i + 2) % 5, (i + 3) % 5], cameoAt: cameo ? 0 : null, cameo, loreAt: null, trickAt: scenes[s][i]!.trick ? 0 : null },
            step: 0, total: 4, finds: ['fish_koi'], materials: { mat_scales_f: 1 }, coins: 60, skillXp: 30,
            last: { choice: 'risky', outcome: { items: {}, coins: 0, skillXp: 5, find: null, failed: true }, line: scenes[s][i]!.fail },
            lore: { itemId: 'fish_koi', added: false }, deadline: Date.now() + 90_000, ended: null, shared: false,
          };
          const step = stepView(run, p);
          expectValidRows(step.components, `${s} scene ${i} cameo ${cameo?.npc}`);
          expect(text(step)).not.toMatch(/undefined|null|TODO|lorem/i);
          if (cameo) expect(text(step)).toContain(cameo.line.slice(0, 20));
        }
      }
      const done: Run = {
        id: 'ffff0000', userId: ID(9), guildId: null, skill: s, tier: 2, plan: planRun(s, 2, seededRng(1)), step: 3, total: 3,
        finds: ['fish_koi', 'gem_ruby'], materials: { mat_ore: 2 }, coins: 80, skillXp: 52, last: null, lore: null, deadline: 0, ended: 'done', shared: false,
      };
      for (const view of [summaryView(done, p, new Date(Date.now() + 60_000)), timedOutView({ ...done, ended: 'timeout' })]) {
        expectValidRows(view.components, `${s} end`);
        expect(text(view)).toMatch(/Golden Koi/);
        expect(text(view)).toMatch(/₪ /);
      }
      expect(JSON.stringify(shareView(done, 'Oct').embeds[0]!.toJSON())).toMatch(/Golden Koi/);
      // The timed-out screen says when you can go again
      expect(text(timedOutView({ ...done, ended: 'timeout' }, new Date(Date.now() + 600_000)))).toMatch(/Next adventure <t:\d+:R>/);
    }
    const picker = pickerView(ID(9), { ...p, tools: { rod: { id: 'rod_old', durability: 10 } } } as unknown as Profile, null, null);
    expectValidRows(picker.components, 'picker');
  });
});

describe('adventure runs (database)', () => {
  useTestDatabase();
  afterEach(() => resetRunsForTest());

  async function adventurer(n: number): Promise<void> {
    await eco.loadProfile(ID(n));
    await User.updateOne({ _id: ID(n) }, { $set: { 'account.xp': totalXpForLevel(5), 'tools.rod': { id: 'rod_old', durability: 20 }, 'tools.shovel': { id: 'shovel_trowel', durability: 20 } } });
  }

  it('a full run grants as it goes, wears the tool once and starts the 30-minute cooldown', async () => {
    await adventurer(1);
    const rng = seededRng(3);
    const start = (await eco.getProfile(ID(1))).wallet;
    let run = await startRun(ID(1), 'fish', 1, null, rng);
    expect(run.total).toBe(stepsFor(1));
    let p = await eco.getProfile(ID(1));
    expect(p.tools?.rod?.durability).toBe(19);
    while (!run.ended) run = await choose(ID(1), run.id, run.step, 'safe', rng);
    expect(run.ended).toBe('done');
    p = await eco.getProfile(ID(1));
    expect(p.wallet - start).toBe(run.coins);
    expect(run.coins).toBe(20 * (run.total));
    expect((p.stats as unknown as Record<string, number>).adventures).toBe(1);
    await expect(startRun(ID(1), 'fish', 1, null, rng)).rejects.toThrow(/ready in/);
    // After the cooldown, it's open again
    await User.updateOne({ _id: ID(1) }, { $set: { 'cooldowns.adventure': new Date(Date.now() - 1000) } });
    await expect(startRun(ID(1), 'fish', 1, null, rng)).resolves.toBeTruthy();
  });

  it('a step that waits more than 90 s ends the run, and everything found so far is kept', async () => {
    await adventurer(2);
    const rng = seededRng(11);
    const t0 = Date.now();
    const start = (await eco.getProfile(ID(2))).wallet;
    let run = await startRun(ID(2), 'dig', 1, null, rng, t0);
    run = await choose(ID(2), run.id, 0, 'safe', rng, t0 + 10_000);
    const coinsAfterOne = run.coins;
    expect(coinsAfterOne).toBe(20);
    run = await choose(ID(2), run.id, 1, 'safe', rng, run.deadline + 1);
    expect(run.ended).toBe('timeout');
    expect(activeRun(ID(2))).toBeUndefined();
    const p = await eco.getProfile(ID(2));
    expect(p.wallet - start).toBe(coinsAfterOne);
    const mats = Object.entries(run.materials);
    expect(mats.length).toBeGreaterThan(0);
    const inv = inventoryOf(p);
    for (const [id, q] of mats) expect(inv[id] ?? 0, id).toBeGreaterThanOrEqual(q);
  });

  it('two clicks on the same step pay exactly once, and the finishing reward is paid once', async () => {
    await adventurer(4);
    const rng = seededRng(5);
    const start = await eco.getProfile(ID(4));
    let run = await startRun(ID(4), 'fish', 1, null, rng);
    const [a, b] = await Promise.all([choose(ID(4), run.id, 0, 'safe', rng), choose(ID(4), run.id, 0, 'risky', rng)]);
    expect(a).toBe(b);
    run = a;
    expect(run.step).toBe(1);
    let p = await eco.getProfile(ID(4));
    expect(p.wallet - start.wallet).toBe(run.coins);
    expect((p.skills as Record<string, number>).fish ?? 0).toBe(run.skillXp);
    expect((p.stats as unknown as Record<string, number>).adventureSteps).toBe(1);
    const inv = inventoryOf(p);
    for (const [id, q] of Object.entries(run.materials)) expect(inv[id], id).toBe(q);
    for (const id of run.finds) expect(inv[id], id).toBe(1);
    // finish, then click the last step again: still one finish
    while (!run.ended) run = await choose(ID(4), run.id, run.step, 'safe', rng);
    const last = run.step - 1;
    await choose(ID(4), run.id, last, 'safe', rng).catch(() => undefined);
    p = await eco.getProfile(ID(4));
    expect((p.stats as unknown as Record<string, number>).adventures).toBe(1);
    expect((p.stats as unknown as Record<string, number>).adventureSteps).toBe(run.total);
    expect((p.account?.xp ?? 0) - (start.account?.xp ?? 0)).toBe(adventureRules.finishXp);
  });

  it('needs adventurer level 3, an open area and the region\'s tool', async () => {
    await eco.loadProfile(ID(3));
    await expect(startRun(ID(3), 'fish', 1, null)).rejects.toThrow(/adventurer level 3/);
    await User.updateOne({ _id: ID(3) }, { $set: { 'account.xp': totalXpForLevel(5) } });
    await expect(startRun(ID(3), 'hunt', 1, null)).rejects.toThrow(/need a/);
    await User.updateOne({ _id: ID(3) }, { $set: { 'tools.rod': { id: 'rod_old', durability: 20 } } });
    await expect(startRun(ID(3), 'fish', 3, null)).rejects.toThrow(/Reef needs/);
  });
});
