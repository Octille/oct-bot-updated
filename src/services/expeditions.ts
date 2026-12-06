import { expeditionRules, pets, petRules, type ExpeditionRisk, type PetSpecies } from '../content/pets';
import { bugs } from '../content/bugs';
import { treasures } from '../content/digging';
import { materialId, MATERIALS, type Grade } from '../content/materials';
import { rarities } from '../content/rarity';
import { EconomyError, UserError } from '../lib/errors';
import { chance, defaultRng, pick, weighted, type Rng } from '../lib/rng';
import { apply, getProfile, type Profile } from './economy';
import { noteUse } from './commandStats';
import { petHappiness } from './pets';

/**
 * Pet expeditions (content/pets.ts expeditionRules): send the pet away for 1, 4 or 8 h at a risk level,
 * collect the loot when it's back. Never loses the pet. One at a time.
 */
export interface ExpeditionLoot { coins: number; items: Record<string, number>; failed: boolean; collectible: string | null; xp: number }

/** Collectibles an expedition can bring back: treasures (not fossils), and bugs, rare or below. */
const finds = [...treasures.filter((t) => t.page !== 'fossils' && (t.area ?? 1) === 1), ...bugs]
  .filter((x) => rarities.indexOf(x.rarity) <= rarities.indexOf('rare')).map((x) => x.id);

export function rollExpedition(petLevel: number, hours: number, risk: ExpeditionRisk, rng: Rng = defaultRng): ExpeditionLoot {
  const r = expeditionRules.risk[risk];
  const failed = chance(r.failChance, rng);
  const share = failed ? expeditionRules.failLoot : 1;
  const coins = Math.round(expeditionRules.coinsPerLevelHour * petLevel * hours * r.mult * share);
  const items: Record<string, number> = {};
  const count = Math.max(1, Math.floor(expeditionRules.materials(hours) * share));
  for (let i = 0; i < count; i++) {
    const grade = weighted(['common', 'fine', 'flawless'] as Grade[], (g) => r.grades[g], rng);
    const id = materialId(pick(MATERIALS, rng), grade);
    items[id] = (items[id] ?? 0) + 1;
  }
  const collectible = !failed && chance(r.collectibleChance, rng) ? pick(finds, rng) : null;
  if (collectible) items[collectible] = (items[collectible] ?? 0) + 1;
  return { coins, items, failed, collectible, xp: expeditionRules.xpPerHour * hours };
}

/** Average coins from an expedition (before the material and collectible loot). For BALANCE.md. */
export function expectedExpeditionCoins(petLevel: number, hours: number, risk: ExpeditionRisk): number {
  const r = expeditionRules.risk[risk];
  return expeditionRules.coinsPerLevelHour * petLevel * hours * r.mult * (1 - r.failChance * (1 - expeditionRules.failLoot));
}

export function expeditionState(p: Pick<Profile, 'expedition'>, now = Date.now()): 'home' | 'away' | 'back' {
  const ends = p.expedition?.endsAt;
  if (!ends) return 'home';
  return new Date(ends).getTime() > now ? 'away' : 'back';
}

export async function startExpedition(userId: string, hours: number, risk: ExpeditionRisk, guildId?: string | null): Promise<Date> {
  if (!(expeditionRules.hours as readonly number[]).includes(hours) || !expeditionRules.risk[risk]) throw new UserError("That's not an expedition you can pick.");
  const p = await getProfile(userId);
  if (!p.pet?.species) throw new UserError("You don't have a pet. Adopt one in `/pet`.");
  if ((p.pet.level ?? 1) < expeditionRules.minPetLevel) throw new UserError(`Expeditions open at pet level ${expeditionRules.minPetLevel}. Feed and play with ${p.pet.name} to level up.`);
  if (expeditionState(p) !== 'home') throw new UserError(`${p.pet.name} is already out. Collect them first.`);
  const endsAt = new Date(Date.now() + hours * 3_600_000);
  try {
    await apply(userId, { set: { 'expedition.risk': risk, 'expedition.hours': hours, 'expedition.endsAt': endsAt, 'expedition.ping': false, 'expedition.reminded': false }, where: { 'expedition.endsAt': null } }, { source: 'expedition.start', meta: { hours, risk } });
  } catch (err) {
    if (err instanceof EconomyError) throw new UserError('Something changed. Try again.');
    throw err;
  }
  noteUse(`expedition.start.${risk}`, { userId, guildId });
  return endsAt;
}

/** Collects a finished expedition: coins, materials, maybe a collectible, pet XP (less and a tired pet if it went badly). */
export async function collectExpedition(userId: string, guildId?: string | null, rng: Rng = defaultRng): Promise<ExpeditionLoot & { name: string; species: PetSpecies; levelUp: boolean }> {
  const p = await getProfile(userId);
  if (expeditionState(p) !== 'back') throw new UserError(expeditionState(p) === 'away' ? 'Not back yet.' : 'No expedition to collect.');
  const level = p.pet?.level ?? 1;
  const loot = rollExpedition(level, p.expedition!.hours ?? 1, (p.expedition!.risk ?? 'safe') as ExpeditionRisk, rng);
  let newLevel = level;
  let xp = (p.pet?.xp ?? 0) + loot.xp;
  while (newLevel < petRules.maxLevel && xp >= petRules.xpToNext(newLevel)) { xp -= petRules.xpToNext(newLevel); newLevel++; }
  if (newLevel >= petRules.maxLevel) xp = 0;
  const now = new Date();
  const happiness = Math.max(0, petHappiness(p, now.getTime()) - (loot.failed ? expeditionRules.failHappiness : 0));
  try {
    await apply(userId, {
      wallet: loot.coins || undefined,
      items: loot.items,
      set: { 'expedition.endsAt': null, 'expedition.risk': null, 'expedition.hours': null, 'pet.level': newLevel, 'pet.xp': xp, ...(loot.failed ? { 'pet.happiness': happiness, 'pet.caredAt': now } : {}) },
      where: { 'expedition.endsAt': p.expedition!.endsAt },
    }, { source: 'expedition', meta: { hours: p.expedition!.hours, risk: p.expedition!.risk, failed: loot.failed } });
  } catch (err) {
    if (err instanceof EconomyError) throw new UserError('Already collected.');
    throw err;
  }
  noteUse(loot.failed ? 'expedition.failed' : 'expedition.back', { userId, guildId });
  const species = p.pet!.species as PetSpecies;
  return { ...loot, name: p.pet?.name ?? pets[species].name, species, levelUp: newLevel > level };
}

/** "Ping me when back" (or cancel it) for the current expedition. */
export async function setExpeditionPing(userId: string, on: boolean, guildId?: string | null): Promise<void> {
  const p = await getProfile(userId);
  if (expeditionState(p) !== 'away') throw new UserError('Your pet is home.');
  await apply(userId, { set: { 'expedition.ping': on, 'expedition.reminded': false }, where: { 'expedition.endsAt': p.expedition!.endsAt } }, { source: 'expedition.ping' });
  if (on) noteUse('remind.ping.pet', { userId, guildId });
}
