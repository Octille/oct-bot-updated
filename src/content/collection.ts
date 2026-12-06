import { crops } from './garden';
import { bugs } from './bugs';
import { fishdexRewards, fishSpecies } from './fishing';
import { animals } from './hunting';
import { treasures } from './digging';
import { allGems } from './mining';

/**
 * The collection book (docs/ECONOMY-REWORK.md 5, phase 2 step 1; approved 2026-12-05).
 * Items count as found when you got them yourself (catches, finds, crates, the shop): never through
 * /give, gifts, trades or admin gives (FIND_EXCLUDED_SOURCES), so items can't be passed around to farm
 * rewards. Rewards are one-off coins and titles; the only lasting effect is +1 luck in a page's activity
 * for completing the whole page, at most +3 in total.
 */

export type PageId = 'fish' | 'wildlife' | 'gems' | 'treasures' | 'bugs' | 'fossils' | 'harvest';

export interface BookPage {
  id: PageId;
  title: string;
  emoji: string;
  /** Item ids in book order. Pages without items are hidden until they get some. */
  items: readonly string[];
  /** One-off coins at 25/50/75/100% found (the fish page's are the fishdex rewards, claimed in `fishdexRewards`). */
  steps: readonly { percent: number; coins: number }[];
  /** The activity whose luck goes up by 1 when the whole page is found. */
  luckFor?: 'fish' | 'hunt' | 'dig';
}

export const bookPages: readonly BookPage[] = [
  { id: 'fish', title: 'Fish', emoji: '🐟', items: fishSpecies.map((f) => f.id), steps: fishdexRewards, luckFor: 'fish' },
  {
    id: 'wildlife', title: 'Wildlife', emoji: '🦌', items: animals.map((a) => a.id), luckFor: 'hunt',
    steps: [{ percent: 25, coins: 12_000 }, { percent: 50, coins: 49_000 }, { percent: 75, coins: 163_000 }, { percent: 100, coins: 609_000 }],
  },
  {
    id: 'gems', title: 'Gems', emoji: '💎', items: allGems.map((g) => g.itemId),
    steps: [{ percent: 25, coins: 5_000 }, { percent: 50, coins: 19_000 }, { percent: 75, coins: 63_000 }, { percent: 100, coins: 234_000 }],
  },
  {
    id: 'treasures', title: 'Treasures', emoji: '🏺', luckFor: 'dig',
    items: [
      'lost_sock', 'rubber_duck', 'old_coin', 'golden_ticket', 'dig_bottle', 'dig_arrowhead', 'dig_fossil', 'dig_vase', 'dig_chest', 'dig_crown', 'crime_watch', 'crime_ring', 'crime_bond', 'crime_painting',
      // Old Town and Sunken City (digging areas 2 and 5)
      ...treasures.filter((t) => (t.area ?? 1) > 1 && t.page !== 'fossils').map((t) => t.id),
    ],
    steps: [{ percent: 25, coins: 13_000 }, { percent: 50, coins: 53_000 }, { percent: 75, coins: 175_000 }, { percent: 100, coins: 656_000 }],
  },
  // Coming with the garden and areas (phases 3–4)
  {
    id: 'bugs', title: 'Bugs', emoji: '🐞', items: bugs.map((b) => b.id),
    steps: [{ percent: 25, coins: 23_000 }, { percent: 50, coins: 90_000 }, { percent: 75, coins: 300_000 }, { percent: 100, coins: 1_125_000 }],
  },
  {
    id: 'fossils', title: 'Fossils', emoji: '🦴', items: treasures.filter((t) => t.page === 'fossils').map((t) => t.id),
    steps: [{ percent: 25, coins: 19_000 }, { percent: 50, coins: 75_000 }, { percent: 75, coins: 250_000 }, { percent: 100, coins: 938_000 }],
  },
  {
    id: 'harvest', title: 'Harvest', emoji: '🌽', items: crops.map((c) => c.id),
    steps: [{ percent: 25, coins: 15_000 }, { percent: 50, coins: 60_000 }, { percent: 75, coins: 200_000 }, { percent: 100, coins: 750_000 }],
  },
];

/** Pages with items (the ones shown). */
export const livePages = (): BookPage[] => bookPages.filter((p) => p.items.length > 0);

/** Coins for an area's set, by area tier. */
export const areaSetCoins: Record<number, number> = { 2: 25_000, 3: 60_000, 4: 120_000, 5: 250_000 };

/** The set of an area's own items (on a page, by item id prefix). */
function areaSet(page: PageId, prefix: string, id: string, name: string, titleName: string, tier: number, areaOf: (id: string) => number | undefined): BookSet[] {
  const pageItems = bookPages.find((p) => p.id === page)!.items;
  const items = pageItems.filter((i) => i.startsWith(`${prefix}_`) && areaOf(i) === tier);
  return [{ id, page, name, items, coins: areaSetCoins[tier]!, title: `title_${id}`, titleName }];
}

export interface BookSet {
  id: string;
  page: PageId;
  name: string;
  items: readonly string[];
  coins: number;
  /** The title cosmetic it gives (content/cosmetics.ts, exclusive: 'collection'). */
  title: string;
  titleName: string;
}

export const bookSets: readonly BookSet[] = [
  { id: 'river', page: 'fish', name: 'River Regulars', items: ['fish_perch', 'fish_carp', 'fish_bass', 'fish_catfish', 'fish_trout', 'fish_salmon'], coins: 20_000, title: 'title_river_regular', titleName: 'River Regular' },
  { id: 'ocean', page: 'fish', name: 'Open Ocean', items: ['fish_sardine', 'fish_mackerel', 'fish_tuna', 'fish_swordfish', 'fish_shark'], coins: 60_000, title: 'title_deep_blue', titleName: 'Deep Blue' },
  { id: 'oddfish', page: 'fish', name: 'Odd Fish', items: ['fish_puffer', 'fish_octopus', 'fish_coelacanth'], coins: 100_000, title: 'title_oddball_angler', titleName: 'Oddball Angler' },
  { id: 'legends', page: 'fish', name: 'Living Legends', items: ['fish_koi', 'fish_kraken'], coins: 250_000, title: 'title_kraken_tamer', titleName: 'Kraken Tamer' },
  { id: 'smallgame', page: 'wildlife', name: 'Small Game', items: ['hunt_rabbit', 'hunt_squirrel', 'hunt_pheasant', 'hunt_turkey'], coins: 15_000, title: 'title_small_game', titleName: 'Small Game Hunter' },
  { id: 'woodland', page: 'wildlife', name: 'Woodland', items: ['hunt_duck', 'hunt_fox', 'hunt_deer', 'hunt_boar'], coins: 40_000, title: 'title_woodland_tracker', titleName: 'Woodland Tracker' },
  { id: 'apex', page: 'wildlife', name: 'Apex', items: ['hunt_wolf', 'hunt_bear', 'hunt_moose', 'hunt_stag'], coins: 150_000, title: 'title_apex_hunter', titleName: 'Apex Hunter' },
  { id: 'precious', page: 'gems', name: 'Precious Three', items: ['gem_emerald', 'gem_sapphire', 'gem_ruby'], coins: 40_000, title: 'title_jeweller', titleName: 'Jeweller' },
  { id: 'lostfound', page: 'treasures', name: 'Lost and Found', items: ['lost_sock', 'rubber_duck', 'old_coin', 'golden_ticket'], coins: 15_000, title: 'title_rummager', titleName: 'Rummager' },
  { id: 'buried', page: 'treasures', name: 'Buried History', items: ['dig_bottle', 'dig_arrowhead', 'dig_fossil', 'dig_vase', 'dig_chest', 'dig_crown'], coins: 120_000, title: 'title_archaeologist', titleName: 'Archaeologist' },
  { id: 'heist', page: 'treasures', name: 'The Heist', items: ['crime_watch', 'crime_ring', 'crime_bond', 'crime_painting'], coins: 150_000, title: 'title_heist_crew', titleName: 'Heist Crew' },
  // One set per area beyond the first (content/skills.ts): ₪25k / 60k / 120k / 250k for areas 2–5
  ...areaSet('fish', 'fish', 'river', 'River Run', 'River Runner', 2, (id) => fishSpecies.find((f) => f.id === id)?.area),
  ...areaSet('fish', 'fish', 'reef', 'Reef Life', 'Reef Diver', 3, (id) => fishSpecies.find((f) => f.id === id)?.area),
  ...areaSet('fish', 'fish', 'deepsea', 'Deep Sea', 'Deep Diver', 4, (id) => fishSpecies.find((f) => f.id === id)?.area),
  ...areaSet('fish', 'fish', 'abyss', 'Abyssal', 'Abyss Walker', 5, (id) => fishSpecies.find((f) => f.id === id)?.area),
  ...areaSet('wildlife', 'hunt', 'forest', 'Forest Floor', 'Forest Ranger', 2, (id) => animals.find((a) => a.id === id)?.area),
  ...areaSet('wildlife', 'hunt', 'tundra', 'Tundra', 'Tundra Tracker', 3, (id) => animals.find((a) => a.id === id)?.area),
  ...areaSet('wildlife', 'hunt', 'jungle', 'Jungle Kings', 'Jungle Stalker', 4, (id) => animals.find((a) => a.id === id)?.area),
  ...areaSet('wildlife', 'hunt', 'badlands', 'Badlands', 'Storm Chaser', 5, (id) => animals.find((a) => a.id === id)?.area),
  ...areaSet('gems', 'gem', 'copper', 'Copper Caves', 'Coppersmith', 2, (id) => allGems.find((g) => g.itemId === id)?.area),
  ...areaSet('gems', 'gem', 'grotto', 'Crystal Grotto', 'Crystal Seeker', 3, (id) => allGems.find((g) => g.itemId === id)?.area),
  ...areaSet('gems', 'gem', 'magma', 'Magma Depths', 'Magma Born', 4, (id) => allGems.find((g) => g.itemId === id)?.area),
  ...areaSet('gems', 'gem', 'void', 'Void Rift', 'Void Touched', 5, (id) => allGems.find((g) => g.itemId === id)?.area),
  ...areaSet('treasures', 'dig', 'oldtown', 'Old Town', 'Town Historian', 2, (id) => treasures.find((t) => t.id === id)?.area),
  ...areaSet('fossils', 'fos', 'desert', 'Desert Bones', 'Bone Digger', 3, (id) => treasures.find((t) => t.id === id)?.area),
  ...areaSet('fossils', 'fos', 'glacier', 'Ice Age', 'Frost Digger', 4, (id) => treasures.find((t) => t.id === id)?.area),
  ...areaSet('treasures', 'dig', 'sunken', 'Sunken City', 'Atlantean', 5, (id) => treasures.find((t) => t.id === id)?.area),
  // Garden (content/garden.ts): one set per grow time
  ...([[1, 'quick', 'Quick Growers', 'Green Thumb', 20_000], [4, 'veg', 'Veg Patch', 'Gardener', 40_000], [8, 'big', 'Big Harvest', 'Harvester', 80_000], [24, 'rare', 'Rare Blooms', 'Master Gardener', 150_000]] as const)
    .map(([h, id, name, titleName, coins]): BookSet => ({ id: `garden_${id}`, page: 'harvest', name, items: crops.filter((c) => c.growHours === h && !c.tide && !c.hybrid).map((c) => c.id), coins, title: `title_garden_${id}`, titleName })),
  { id: 'tidepool', page: 'harvest', name: 'Tide Pool', items: crops.filter((c) => c.tide).map((c) => c.id), coins: 60_000, title: 'title_tidekeeper', titleName: 'Tidekeeper' },
  { id: 'crossbreeds', page: 'harvest', name: 'Crossbreeds', items: crops.filter((c) => c.hybrid).map((c) => c.id), coins: 100_000, title: 'title_crossbreeder', titleName: 'Crossbreeder' },
  // Bugs (content/bugs.ts)
  { id: 'pests', page: 'bugs', name: 'Garden Pests', items: ['bug_ant', 'bug_fly', 'bug_snail', 'bug_slug', 'bug_earwig', 'bug_mite'], coins: 20_000, title: 'title_pest_control', titleName: 'Pest Control' },
  { id: 'beetles', page: 'bugs', name: 'Beetle Hall', items: ['bug_shieldbug', 'bug_scarab', 'bug_longhorn', 'bug_stagbeetle', 'bug_hercules'], coins: 120_000, title: 'title_beetle_keeper', titleName: 'Beetle Keeper' },
];

/** Every item id in the book. */
export const BOOK_ITEMS: readonly string[] = bookPages.flatMap((p) => p.items);
const bookSet = new Set(BOOK_ITEMS);
export const isBookItem = (id: string): boolean => bookSet.has(id);

/** Shinies: 1 in 256 on catches and finds of book items (1 in 200 with a Luck Potion). They sell for 5×. */
export const shinyRules = { chance: 1 / 256, luckyChance: 1 / 200, sellMult: 5 } as const;
export const SHINY_SUFFIX = '_s';
export const shinyId = (id: string): string => `${id}${SHINY_SUFFIX}`;
/** `fish_salmon_s` → `fish_salmon`; null for anything that isn't a shiny. */
export function baseOfShiny(id: string): string | null {
  if (!id.endsWith(SHINY_SUFFIX)) return null;
  const base = id.slice(0, -SHINY_SUFFIX.length);
  return isBookItem(base) ? base : null;
}

/** Luck for completing pages: +1 in the page's activity, at most +3 in total. */
export const bookLuckCap = 3;

/** Item gains from these sources don't count as finds (items passed between players, admin gives). */
export const FIND_EXCLUDED_SOURCES: ReadonlySet<string> = new Set(['give', 'gift', 'trade', 'eco.give', 'market']);
