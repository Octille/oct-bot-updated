import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import '../src/framework/registry';
import { items, getItem } from '../src/content/items';
import { fishSpecies } from '../src/content/fishing';
import { animals } from '../src/content/hunting';
import { boosts } from '../src/content/consumables';
import { pickaxes, rods, shovels, weapons } from '../src/content/tools';
import { applyItemEmoji, notableRarity, withItemArt } from '../src/lib/itemArt';
import { embed } from '../src/lib/embeds';
import { render } from '../src/ui/screens';
import type { Profile } from '../src/services/economy';

const DIR = join(__dirname, '..', 'assets', 'items');
const tools = [...pickaxes, ...rods, ...weapons, ...shovels];

describe('item art', () => {
  it('every item and tool has its emoji, card picture and manifest entry (run scripts/icons/build-items.ts)', () => {
    const manifest = JSON.parse(readFileSync(join(DIR, 'manifest.json'), 'utf8')) as Record<string, string>;
    for (const { id } of [...items, ...tools]) {
      expect(manifest[id], id).toMatch(/^[0-9a-f]{6}$/);
      expect(existsSync(join(DIR, `${id}.emoji.png`)), id).toBe(true);
      expect(existsSync(join(DIR, `${id}.card.png`)), id).toBe(true);
      // Application emoji names are at most 32 characters
      expect(`it_${id}_${manifest[id]}`.length, id).toBeLessThanOrEqual(32);
    }
  });

  it('swaps every copy of an item\'s emoji (items, fish, animals, tools, boosts)', () => {
    const keep = { salmon: getItem('fish_salmon')!.emoji, fish: fishSpecies.find((f) => f.id === 'fish_salmon')!.emoji, deer: animals.find((a) => a.id === 'hunt_deer')!.emoji, rod: rods[0]!.emoji, xp: boosts.xp.emoji };
    try {
      expect(applyItemEmoji({ fish_salmon: '<:it_fish_salmon_aaaaaa:1>', hunt_deer: '<:it_hunt_deer_bbbbbb:2>', rod_old: '<:it_rod_old_cccccc:3>', xp_boost: '<:it_xp_boost_dddddd:4>', nope: '<:x:5>' })).toBe(4);
      expect(getItem('fish_salmon')!.emoji).toBe('<:it_fish_salmon_aaaaaa:1>');
      expect(fishSpecies.find((f) => f.id === 'fish_salmon')!.emoji).toBe('<:it_fish_salmon_aaaaaa:1>');
      expect(animals.find((a) => a.id === 'hunt_deer')!.emoji).toBe('<:it_hunt_deer_bbbbbb:2>');
      expect(rods[0]!.emoji).toBe('<:it_rod_old_cccccc:3>');
      expect(boosts.xp.emoji).toBe('<:it_xp_boost_dddddd:4>');
    } finally {
      applyItemEmoji({ fish_salmon: keep.salmon, hunt_deer: keep.deer, rod_old: keep.rod, xp_boost: keep.xp });
      fishSpecies.find((f) => f.id === 'fish_salmon')!.emoji = keep.fish;
    }
  });

  it('puts the picture in the embed corner, and only rare and better catches get one', () => {
    const e = embed('economy');
    const files = withItemArt(e, 'fish_koi');
    expect(files).toHaveLength(1);
    expect(e.toJSON().thumbnail?.url).toBe('attachment://fish_koi.png');
    expect(withItemArt(embed('economy'), 'not_an_item')).toEqual([]);
    expect(notableRarity('common')).toBe(false);
    expect(notableRarity('rare')).toBe(true);
  });

  it('screens always replace attachments: the item screen sends its picture, other screens clear it', () => {
    const p = { _id: '1', wallet: 0, bank: 0, account: { xp: 0, level: 0, prestige: 0 }, inventory: { crate_common: 2 }, cooldowns: {}, tools: {}, stats: {}, boosts: {}, lockedItems: [], cosmetics: { owned: [] }, settings: {} } as unknown as Profile;
    const ctx = { owner: '1', origin: 'c' as const, profile: p, userName: 'Oct' };
    const item = render('inv.item.crate_common.all.0', ctx);
    expect(item.files).toHaveLength(1);
    expect(item.attachments).toEqual([]);
    expect(item.embeds[0]!.toJSON().thumbnail?.url).toBe('attachment://crate_common.png');
    const list = render('inv.all.0', ctx);
    expect(list.files).toEqual([]);
    expect(list.attachments).toEqual([]);
    const about = render('help.about', ctx).embeds[0]!.toJSON().description!;
    expect(about).toMatch(/game-icons\.net/);
    expect(about.length).toBeLessThan(4096);
  });
});
