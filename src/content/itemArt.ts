/**
 * Item art (art phase A, docs/ECONOMY-REWORK.md 13.6): every item and tool has a picture on its rarity
 * frame, built by scripts/icons/build-items.ts into assets/items/ and uploaded by the bot as application
 * emoji (src/lib/itemArt.ts). Until an item's emoji is uploaded, its standard emoji is shown.
 */

/** Application emoji names: `it_<item id>_<hash>`, so changed art is uploaded under a new name. */
export const ITEM_EMOJI_PREFIX = 'it_';

/**
 * The credit the game-icons.net licence (CC BY 3.0) asks for, shown in /help → About. The website's
 * octbot.xyz/credits copies it word for word (`npm run sync-legal` there): after changing it, ask the
 * website session to re-sync (HANDOFF.md).
 */
export const ART_CREDITS = [
  'Item art: icons from [game-icons.net](https://game-icons.net) by Lorc, Delapouite and contributors, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). Recoloured and framed for OctBot; the swordfish, coelacanth, pike, sturgeon, lionfish and hammerhead are our own.',
];
