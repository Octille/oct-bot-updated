import { describe, expect, it } from 'vitest';
import '../src/framework/registry';
import { render } from '../src/ui/screens';
import { mapData } from '../src/ui/screens/map';
import { pixelIslandMap } from '../src/lib/pixelMap';
import type { Profile } from '../src/services/economy';

const ctx = (p: Record<string, unknown>) => ({ owner: '1', origin: 'c' as const, profile: { _id: '1', wallet: 0, bank: 0, ...p } as unknown as Profile, userName: 'Oct', town: 'Coral Cove' });

describe('/map (Oct\'s Island card)', () => {
  it('a new player: the card first, open areas in bold, the next unlock per region, a Go menu per region', () => {
    const out = render('map', ctx({}));
    expect(out.embeds).toHaveLength(2);
    const [card, list] = out.embeds.map((e) => e.toJSON());
    expect(card!.title).toMatch(/Map$/);
    expect(card!.image?.url).toBe('attachment://map.png');
    expect(out.files?.map((f) => f.name)).toEqual(['map.png']);
    const text = list!.description!;
    expect(text).toMatch(/\*\*Coast\*\* · Fishing 1: \*\*Pond\*\*/);
    expect(text).toMatch(/Next: River \(Fishing 10 and a Fiberglass Rod\)/);
    expect(text.match(/Next:/g)).toHaveLength(4);
    // No list of every locked area: one "Next" line per region only
    expect(text).not.toMatch(/Abyss|Void Rift|Badlands|Sunken City/);
    // Level and tool together read as one bracket
    const both = render('map', ctx({ skills: { mine: 25 * 19 ** 2 }, tools: { pickaxe: { id: 'pick_iron' } } })).embeds[1]!.toJSON().description!;
    expect(both).toMatch(/Next: Magma Depths \(Mining 30 and a Gold Pickaxe\)/);
    expect(out.components.length).toBeLessThanOrEqual(5);
  });

  it('marks the last area you went to, and every area is open for a maxed player', () => {
    const xp = 25 * 49 ** 2;
    const p = {
      skills: { fish: xp, mine: xp, hunt: xp, dig: xp },
      tools: { rod: { id: 'rod_legend' }, pickaxe: { id: 'pick_excavator' }, weapon: { id: 'weapon_harpoon' }, shovel: { id: 'shovel_treasure' } },
      areas: { dig: 5 },
      cooldowns: new Map([['fish', new Date(1000)], ['dig', new Date(5000)]]),
    };
    const d = mapData(ctx(p));
    expect(d.here).toEqual({ region: 'dig', tier: 5 });
    expect(Object.values(d.regions).flat().every((a) => a.locked === null)).toBe(true);
    const text = render('map', ctx(p)).embeds[1]!.toJSON().description!;
    expect(text).not.toMatch(/Next:/);
  });

  it('draws the card at 2× (672×472) quickly', () => {
    const t = Date.now();
    const png = pixelIslandMap(mapData(ctx({})));
    expect(png.readUInt32BE(16)).toBe(672);
    expect(png.readUInt32BE(20)).toBe(472);
    pixelIslandMap(mapData(ctx({})));
    expect(Date.now() - t).toBeLessThan(2000);
  });
});
