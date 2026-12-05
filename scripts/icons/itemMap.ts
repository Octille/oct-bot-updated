/**
 * Item art mapping (art phase A, docs/ECONOMY-REWORK.md 13.6): every item and tool → a game-icons.net icon
 * (CC BY 3.0) and the rarity frame it sits on. Items take their rarity from content/items.ts; tools have no
 * rarity in the game, so they're framed by tier (cheapest common → best legendary/mythic).
 * `loose` marks an icon that only approximates the thing (no closer icon exists in the set).
 */
export interface ArtEntry { icon: string; rarity?: string; loose?: string }

/** Items: rarity comes from content/items.ts. */
export const ITEM_ART: Record<string, ArtEntry> = {
  // Fish (one icon each)
  fish_sardine: { icon: 'double-fish' },
  fish_perch: { icon: 'tropical-fish', loose: 'an angelfish shape; no perch icon' },
  fish_carp: { icon: 'flatfish', loose: 'a round-bodied flatfish; no carp icon' },
  fish_mackerel: { icon: 'fishing', loose: 'a generic fish on a hook' },
  fish_bass: { icon: 'piranha', loose: 'big-mouthed fish, but with piranha teeth' },
  fish_trout: { icon: 'flying-trout' },
  fish_catfish: { icon: 'angler-fish', loose: 'an anglerfish; no catfish (whiskers) icon' },
  fish_salmon: { icon: 'salmon' },
  fish_puffer: { icon: 'porcupinefish' },
  fish_tuna: { icon: 'fishing-lure', loose: 'a sleek fish-shaped lure; no tuna icon' },
  fish_swordfish: { icon: 'spearfishing', loose: 'a fish with a spear through it, standing in for the bill' },
  fish_octopus: { icon: 'octopus' },
  fish_shark: { icon: 'shark-fin' },
  fish_koi: { icon: 'circling-fish' },
  fish_coelacanth: { icon: 'sea-creature', loose: 'a prehistoric sea creature (humps), not the fish itself' },
  fish_kraken: { icon: 'giant-squid' },
  // Hunting
  hunt_rabbit: { icon: 'rabbit' },
  hunt_squirrel: { icon: 'squirrel' },
  hunt_pheasant: { icon: 'rooster', loose: 'a rooster; no pheasant icon' },
  hunt_duck: { icon: 'duck' },
  hunt_fox: { icon: 'fox' },
  hunt_turkey: { icon: 'chicken', loose: 'a chicken; no turkey icon' },
  hunt_deer: { icon: 'deer' },
  hunt_boar: { icon: 'boar' },
  hunt_wolf: { icon: 'wolf-head' },
  hunt_bear: { icon: 'bear-head' },
  hunt_moose: { icon: 'deer-head', loose: 'an antlered deer head; no moose icon' },
  hunt_stag: { icon: 'stag-head' },
  hunt_phoenix: { icon: 'eagle-emblem', loose: 'a heraldic eagle; no phoenix (fire bird) icon' },
  // Digging
  dig_bottle: { icon: 'beer-bottle' },
  dig_arrowhead: { icon: 'arrowhead' },
  dig_fossil: { icon: 'ammonite-fossil' },
  dig_vase: { icon: 'amphora' },
  dig_chest: { icon: 'open-treasure-chest' },
  dig_crown: { icon: 'jewel-crown' },
  dig_worm: { icon: 'earth-worm' },
  dig_cap: { icon: 'bottle-cap' },
  // Crime
  crime_watch: { icon: 'pocket-watch' },
  crime_ring: { icon: 'diamond-ring' },
  crime_bond: { icon: 'scroll-unfurled', loose: 'a scroll, standing in for a bond certificate' },
  crime_painting: { icon: 'mona-lisa' },
  // Gems
  gem_quartz: { icon: 'crystal-cluster' },
  gem_emerald: { icon: 'emerald' },
  gem_sapphire: { icon: 'cut-diamond', loose: 'a cut gem; no sapphire icon (the blue frame does the work)' },
  gem_ruby: { icon: 'fire-gem' },
  gem_octite: { icon: 'floating-crystal' },
  // Collectibles
  lost_sock: { icon: 'socks' },
  rubber_duck: { icon: 'plastic-duck' },
  old_coin: { icon: 'crown-coin' },
  golden_ticket: { icon: 'ticket' },
  v2_shirt: { icon: 't-shirt' },
  v2_pants: { icon: 'trousers' },
  v2_cookie: { icon: 'cookie' },
  snowflake: { icon: 'snowflake-1' },
  // Consumables
  xp_boost: { icon: 'lightning-helix' },
  coin_boost: { icon: 'money-stack' },
  luck_potion: { icon: 'round-potion' },
  bank_note: { icon: 'banknote' },
  streak_freeze: { icon: 'ice-cube' },
  padlock: { icon: 'padlock' },
  guard_dog: { icon: 'sitting-dog' },
  scratch_card: { icon: 'card-pick', loose: 'playing cards with a magnifier; no scratch-card icon' },
  // Crates: from a plain crate up to an open treasure chest
  crate_common: { icon: 'wooden-crate' },
  crate_vote: { icon: 'vote' },
  crate_rare: { icon: 'chest' },
  crate_gift: { icon: 'present' },
  crate_epic: { icon: 'locked-chest' },
  crate_legendary: { icon: 'open-chest' },
};

/** Tools: framed by tier. Tiers of one tool share an icon where the set has only one (the frame tells them apart). */
export const TOOL_ART: Record<string, ArtEntry> = {
  pick_wood: { icon: 'war-pick', rarity: 'common' },
  pick_stone: { icon: 'war-pick', rarity: 'common' },
  pick_iron: { icon: 'war-pick', rarity: 'uncommon' },
  pick_gold: { icon: 'war-pick', rarity: 'rare' },
  pick_diamond: { icon: 'war-pick', rarity: 'epic' },
  pick_drill: { icon: 'drill', rarity: 'legendary' },
  pick_excavator: { icon: 'bulldozer', rarity: 'mythic', loose: 'a bulldozer; the excavator icon is unreadable small' },
  rod_old: { icon: 'fishing-pole', rarity: 'common' },
  rod_fiberglass: { icon: 'fishing-pole', rarity: 'uncommon' },
  rod_carbon: { icon: 'fishing-pole', rarity: 'rare' },
  rod_pro: { icon: 'fishing-pole', rarity: 'epic' },
  rod_legend: { icon: 'trident', rarity: 'legendary' },
  weapon_slingshot: { icon: 'slingshot', rarity: 'common' },
  weapon_bow: { icon: 'bow-arrow', rarity: 'uncommon' },
  weapon_crossbow: { icon: 'crossbow', rarity: 'rare' },
  weapon_rifle: { icon: 'winchester-rifle', rarity: 'epic' },
  weapon_harpoon: { icon: 'harpoon-trident', rarity: 'legendary' },
  shovel_trowel: { icon: 'trowel', rarity: 'common' },
  shovel_spade: { icon: 'spade', rarity: 'uncommon' },
  shovel_steel: { icon: 'spade', rarity: 'rare' },
  shovel_auger: { icon: 'screw', rarity: 'epic', loose: 'a big screw, standing in for an auger' },
  shovel_treasure: { icon: 'drill', rarity: 'legendary' },
};
