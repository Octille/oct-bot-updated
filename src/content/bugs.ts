import type { Rarity } from './rarity';

/**
 * Bugs (docs/ECONOMY-REWORK.md 5, the Bugs page): found while gardening, searching and digging.
 * They sell like treasure of the same rarity (content/digging.ts treasureValue).
 */
export interface Bug { id: string; name: string; emoji: string; rarity: Rarity }

const bug = (key: string, name: string, emoji: string, rarity: Rarity): Bug => ({ id: `bug_${key}`, name, emoji, rarity });

export const bugs: readonly Bug[] = [
  bug('ant', 'Ant', '🐜', 'common'),
  bug('fly', 'Fly', '🪰', 'common'),
  bug('snail', 'Garden Snail', '🐌', 'common'),
  bug('slug', 'Slug', '🐌', 'common'),
  bug('earwig', 'Earwig', '🐛', 'common'),
  bug('mite', 'Dust Mite', '🦠', 'common'),
  bug('ladybug', 'Ladybug', '🐞', 'uncommon'),
  bug('cricket', 'Cricket', '🦗', 'uncommon'),
  bug('bee', 'Bee', '🐝', 'uncommon'),
  bug('caterpillar', 'Caterpillar', '🐛', 'uncommon'),
  bug('spider', 'Garden Spider', '🕷️', 'uncommon'),
  bug('shieldbug', 'Shield Bug', '🪲', 'uncommon'),
  bug('butterfly', 'Butterfly', '🦋', 'rare'),
  bug('dragonfly', 'Dragonfly', '🪰', 'rare'),
  bug('centipede', 'Centipede', '🐛', 'rare'),
  bug('wasp', 'Wasp', '🐝', 'rare'),
  bug('mantis', 'Praying Mantis', '🦗', 'epic'),
  bug('scarab', 'Scarab', '🪲', 'epic'),
  bug('longhorn', 'Longhorn Beetle', '🪲', 'epic'),
  bug('tarantula', 'Tarantula', '🕷️', 'epic'),
  bug('stagbeetle', 'Stag Beetle', '🪲', 'legendary'),
  bug('goldscarab', 'Golden Scarab', '🪲', 'legendary'),
  bug('hercules', 'Hercules Beetle', '🪲', 'legendary'),
  bug('moonbug', 'Moonbug', '🌙', 'mythic'),
];

/** Rarity weights for a found bug. */
export const bugRarityWeights: Record<Rarity, number> = { common: 55, uncommon: 26, rare: 12, epic: 5, legendary: 1.8, mythic: 0.2 };

/** Chance of a bug per /search and per /dig (garden harvests: content/garden.ts). */
export const bugFindChance = { search: 0.03, dig: 0.03 } as const;
