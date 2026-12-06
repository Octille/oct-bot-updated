/** Pets: one per player. Keep them happy (≥ 50) for their perk, which grows with their level. */

export type PetSpecies = 'dog' | 'cat' | 'parrot' | 'octopus';

export const pets: Record<PetSpecies, { name: string; emoji: string; price: number; perk: string; perkAtMax: number }> = {
  dog: { name: 'Dog', emoji: '🐕', price: 40_000, perk: 'Robbers have a lower chance against you', perkAtMax: 0.1 },
  cat: { name: 'Cat', emoji: '🐈', price: 40_000, perk: 'Extra luck on fish, hunt, mine and dig', perkAtMax: 1 },
  parrot: { name: 'Parrot', emoji: '🦜', price: 40_000, perk: 'More coins from every activity', perkAtMax: 0.05 },
  octopus: { name: 'Octopus', emoji: '🐙', price: 60_000, perk: 'More adventurer XP', perkAtMax: 0.1 },
};

export const petRules = {
  minLevel: 5,
  maxLevel: 10,
  /** XP to the next pet level. */
  xpToNext: (level: number) => 100 * level,
  /** Happiness lost per hour since it was last cared for. */
  decayPerHour: 2,
  happyAt: 50,
  feed: { cost: 500, happiness: 30, xp: 20, cooldownHours: 4 },
  play: { happiness: 15, xp: 10, cooldownHours: 2 },
} as const;

/**
 * Pet expeditions (docs/ECONOMY-REWORK.md 3; phase 2 step 4). One at a time, from pet level 3. The perk
 * is off while the pet is away. A failed trip brings back half the loot and a tired pet; it's never lost.
 * Coin rate tuned to the income guard (garden + expeditions ≤ 6.5% of daily income).
 */
export type ExpeditionRisk = 'safe' | 'normal' | 'risky';
export const expeditionRules = {
  minPetLevel: 3,
  hours: [1, 4, 8] as const,
  /** Coins per hour per pet level, before the risk multiplier. */
  coinsPerLevelHour: 13,
  risk: {
    safe: { label: 'Safe', mult: 1, failChance: 0, collectibleChance: 0.02, grades: { common: 100, fine: 0, flawless: 0 } },
    normal: { label: 'Normal', mult: 1.3, failChance: 0.1, collectibleChance: 0.05, grades: { common: 70, fine: 30, flawless: 0 } },
    risky: { label: 'Risky', mult: 1.7, failChance: 0.25, collectibleChance: 0.1, grades: { common: 45, fine: 40, flawless: 15 } },
  } as Record<ExpeditionRisk, { label: string; mult: number; failChance: number; collectibleChance: number; grades: { common: number; fine: number; flawless: number } }>,
  /** Materials: 2, plus 1 for every 2 hours away. */
  materials: (hours: number) => 2 + Math.floor(hours / 2),
  /** A failed trip: this share of the loot, and this much happiness lost. */
  failLoot: 0.5,
  failHappiness: 30,
  xpPerHour: 5,
} as const;
