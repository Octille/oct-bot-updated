import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AttachmentBuilder, type Client, type EmbedBuilder } from 'discord.js';
import { boosts } from '../content/consumables';
import { treasures } from '../content/digging';
import { fishSpecies } from '../content/fishing';
import { animals } from '../content/hunting';
import { ITEM_EMOJI_PREFIX } from '../content/itemArt';
import { items } from '../content/items';
import { pickaxes, rods, shovels, weapons } from '../content/tools';
import { pets } from '../content/pets';
import { npcs } from '../content/townsfolk';
import { logError, logInfo } from './logger';

/**
 * Item art at runtime (src/content/itemArt.ts). At startup the bot uploads any new or changed item emoji
 * itself (from assets/items/, so no token leaves the server), removes stale ones, and swaps each item's
 * `emoji` for its application emoji everywhere: inventory, shop, catches, crates, buttons. Items whose
 * emoji isn't there keep their standard emoji.
 */
const DIR = join(__dirname, '..', '..', 'assets', 'items');
const NAME = new RegExp(`^${ITEM_EMOJI_PREFIX}(.+)_([0-9a-f]{6})$`);

function manifest(): Record<string, string> {
  try {
    return JSON.parse(readFileSync(join(DIR, 'manifest.json'), 'utf8')) as Record<string, string>;
  } catch {
    return {};
  }
}

/** Everything that carries its own copy of an item's emoji, by item id. */
function holders(): Map<string, { emoji: string }[]> {
  const out = new Map<string, { emoji: string }[]>();
  const add = (id: string, o: { emoji: string }) => out.set(id, [...(out.get(id) ?? []), o]);
  for (const list of [items, fishSpecies, animals, treasures, pickaxes, rods, weapons, shovels]) {
    for (const o of list as readonly { id: string; emoji: string }[]) add(o.id, o);
  }
  // Pets (art phase B): `pet_<species>`
  for (const [species, info] of Object.entries(pets)) add(`pet_${species}`, info);
  // Townsfolk portraits (RPG): `npc_<id>`, shown in quest titles and dialogue, the journal and their buttons
  for (const n of npcs) add(`npc_${n.id}`, n as unknown as { emoji: string });
  const boostItem: Record<string, string> = { xp: 'xp_boost', coin: 'coin_boost', luck: 'luck_potion' };
  for (const [kind, b] of Object.entries(boosts)) if (boostItem[kind]) add(boostItem[kind]!, b);
  return out;
}

/** Points every copy of these items' emoji at their application emoji (`id` → `<:name:id>`). */
export function applyItemEmoji(emojis: Record<string, string>): number {
  const all = holders();
  let n = 0;
  for (const [id, markup] of Object.entries(emojis)) {
    for (const o of all.get(id) ?? []) o.emoji = markup;
    if (all.has(id)) n++;
  }
  return n;
}

/** Uploads new or changed item emoji, removes stale ones, then swaps them in. Never throws. */
export async function syncItemArt(client: Client<true>): Promise<void> {
  try {
    const want = manifest();
    const existing = [...(await client.application.emojis.fetch()).values()].filter((e) => e.name?.startsWith(ITEM_EMOJI_PREFIX));
    const live: Record<string, string> = {};
    const stale: typeof existing = [];
    for (const e of existing) {
      const m = NAME.exec(e.name!);
      if (m && want[m[1]!] === m[2]) live[m[1]!] = `<:${e.name}:${e.id}>`;
      else stale.push(e);
    }
    applyItemEmoji(live);
    const missing = Object.keys(want).filter((id) => !live[id] && existsSync(join(DIR, `${id}.emoji.png`)));
    for (const id of missing) {
      const name = `${ITEM_EMOJI_PREFIX}${id}_${want[id]}`;
      const e = await client.application.emojis.create({ attachment: readFileSync(join(DIR, `${id}.emoji.png`)), name });
      live[id] = `<:${e.name}:${e.id}>`;
      applyItemEmoji({ [id]: live[id]! });
    }
    for (const e of stale) await e.delete().catch((err) => logError('item art: delete', err));
    logInfo('item art', `${Object.keys(live).length}/${Object.keys(want).length} item emoji in use${missing.length ? `, ${missing.length} uploaded` : ''}${stale.length ? `, ${stale.length} stale removed` : ''}`);
  } catch (err) {
    logError('item art', err);
  }
}

/** Catches this rare or better show the item's picture. */
export function notableRarity(rarity: string): boolean {
  return rarity === 'rare' || rarity === 'epic' || rarity === 'legendary' || rarity === 'mythic';
}

const cardCache = new Map<string, Buffer | null>();
/** Puts the item's art in the embed's corner. Returns the file to send with it (none if there's no art). */
export function withItemArt(embed: EmbedBuilder, id: string): AttachmentBuilder[] {
  if (!cardCache.has(id)) {
    const file = join(DIR, `${id}.card.png`);
    cardCache.set(id, existsSync(file) ? readFileSync(file) : null);
  }
  const png = cardCache.get(id);
  if (!png) return [];
  const name = `${id}.png`;
  embed.setThumbnail(`attachment://${name}`);
  return [new AttachmentBuilder(png, { name })];
}
