/**
 * Item art (art phase A, docs/ECONOMY-REWORK.md 13.6): every item and tool has a picture on its rarity
 * frame, built by scripts/icons/build-items.ts into assets/items/ and uploaded by the bot as application
 * emoji (src/lib/itemArt.ts). Until an item's emoji is uploaded, its standard emoji is shown.
 */

/** Application emoji names: `it_<item id>_<hash>`, so changed art is uploaded under a new name. */
export const ITEM_EMOJI_PREFIX = 'it_';

/**
 * Art credits shown in /help → About. The website's octbot.xyz/credits copies them word for word
 * (`npm run sync-legal` there): after changing them, ask the website session to re-sync (HANDOFF.md).
 */
export const ART_CREDITS = [
  "Item, fish, animal, crop and pet art: OctBot's own pixel art (docs/ART.md). Interface icons: [Tabler Icons](https://tabler.io/icons) (MIT).",
];
