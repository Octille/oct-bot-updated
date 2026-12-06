import type { Rarity } from './rarity';

/** /hunt — something bursts from one of three bushes; click that bush in time. */

export interface Animal {
  id: string;
  name: string;
  emoji: string;
  rarity: Rarity;
  /** Hunting area (content/skills.ts); 1 = the Meadow. */
  area?: number;
}

export const animals: readonly Animal[] = [
  { id: 'hunt_rabbit', name: 'Rabbit', emoji: '🐇', rarity: 'common' },
  { id: 'hunt_squirrel', name: 'Squirrel', emoji: '🐿️', rarity: 'common' },
  { id: 'hunt_pheasant', name: 'Pheasant', emoji: '🐦', rarity: 'common' },
  { id: 'hunt_duck', name: 'Mallard', emoji: '🦆', rarity: 'uncommon' },
  { id: 'hunt_fox', name: 'Red Fox', emoji: '🦊', rarity: 'uncommon' },
  { id: 'hunt_turkey', name: 'Wild Turkey', emoji: '🦃', rarity: 'uncommon' },
  { id: 'hunt_deer', name: 'Deer', emoji: '🦌', rarity: 'rare' },
  { id: 'hunt_boar', name: 'Wild Boar', emoji: '🐗', rarity: 'rare' },
  { id: 'hunt_wolf', name: 'Grey Wolf', emoji: '🐺', rarity: 'epic' },
  { id: 'hunt_bear', name: 'Grizzly', emoji: '🐻', rarity: 'epic' },
  { id: 'hunt_moose', name: 'Moose', emoji: '🫎', rarity: 'legendary' },
  { id: 'hunt_stag', name: 'White Stag', emoji: '🤍', rarity: 'legendary' },
  { id: 'hunt_phoenix', name: 'Phoenix', emoji: '🐦‍🔥', rarity: 'mythic' },
  // Forest (area 2)
  { id: 'hunt_badger', name: 'Badger', emoji: '🦡', rarity: 'common', area: 2 },
  { id: 'hunt_owl', name: 'Owl', emoji: '🦉', rarity: 'uncommon', area: 2 },
  { id: 'hunt_lynx', name: 'Lynx', emoji: '🐈', rarity: 'rare', area: 2 },
  { id: 'hunt_blackbear', name: 'Black Bear', emoji: '🐻', rarity: 'epic', area: 2 },
  // Tundra (area 3)
  { id: 'hunt_hare', name: 'Arctic Hare', emoji: '🐇', rarity: 'uncommon', area: 3 },
  { id: 'hunt_arcticfox', name: 'Arctic Fox', emoji: '🦊', rarity: 'rare', area: 3 },
  { id: 'hunt_ram', name: 'Bighorn Ram', emoji: '🐏', rarity: 'epic', area: 3 },
  { id: 'hunt_polarbear', name: 'Polar Bear', emoji: '🐻‍❄️', rarity: 'legendary', area: 3 },
  // Jungle (area 4)
  { id: 'hunt_toucan', name: 'Toucan', emoji: '🐦', rarity: 'rare', area: 4 },
  { id: 'hunt_python', name: 'Python', emoji: '🐍', rarity: 'epic', area: 4 },
  { id: 'hunt_tiger', name: 'Bengal Tiger', emoji: '🐅', rarity: 'legendary', area: 4 },
  { id: 'hunt_gorilla', name: 'Silverback', emoji: '🦍', rarity: 'legendary', area: 4 },
  // Badlands (area 5)
  { id: 'hunt_vulture', name: 'Vulture', emoji: '🦅', rarity: 'epic', area: 5 },
  { id: 'hunt_scorpion', name: 'Giant Scorpion', emoji: '🦂', rarity: 'legendary', area: 5 },
  { id: 'hunt_bison', name: 'Bison', emoji: '🦬', rarity: 'legendary', area: 5 },
  { id: 'hunt_thunderbird', name: 'Thunderbird', emoji: '🦅', rarity: 'mythic', area: 5 },
];

/** Base rarity weights (Slingshot). Weapon luck moves weight away from common. */
export const animalRarityWeights: Record<Rarity, number> = {
  common: 60, uncommon: 25, rare: 10, epic: 4, legendary: 0.9, mythic: 0.1,
};
export const huntLuckPerPoint = 0.35;

/** Trophy sell price; anything a better weapon adds on top is paid instantly. */
export const animalValue: Record<Rarity, number> = {
  common: 45, uncommon: 130, rare: 420, epic: 1_300, legendary: 5_000, mythic: 21_000,
};

/** Time to click the right bush, by rarity (before the weapon's bonus). Never below 1.2s. */
export const huntWindowMs: Record<Rarity, number> = {
  common: 2_000, uncommon: 1_800, rare: 1_600, epic: 1_400, legendary: 1_300, mythic: 1_200,
};

/** Wait before something appears, in ms. */
export const huntDelay = { minMs: 800, maxMs: 2_500 } as const;
