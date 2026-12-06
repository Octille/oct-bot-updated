# OctBot art bible (pixel art, draft for approval)

OctBot's art is hand-placed pixel art: every sprite is a text pixel grid in the repo, drawn from one palette, rendered with nearest-neighbour scaling. No vector shapes, no gradients, no icon packs. Cards are built from sprites, 9-slice frames and a pixel font.

Status: **draft**. Nothing here is built; the pilot (Oct, 6 items, `/garden`) comes after this is approved.

## 0. Where pixel art goes (owner's rule, 2026-12-06)

- **Bot interface = crisp line icons** (our Tabler set, `src/content/icons.ts`): the music player, TTS, settings, moderation, help, menus, buttons, status icons (success, error, warning, info), rarity gems, badges, medals, and everything in titles, headers and buttons.
- **Game world = pixel art**: items, fish, animals, gems, crops, materials, seeds, tools, pets, crates, garden stages, and the game cards (garden, collection book; later the map and town).
- The 89 pixel UI icons in `assets/sprites/icons/` stay in the repo, unused.
- **Townsfolk portraits** (`assets/sprites/chars/`, emoji `it_npc_<id>`) are game-world characters, not interface icons: they appear next to their quests, journal lines and dialogue, and may sit on grey buttons (the one exception to "icons only on green/blue buttons").

## 1. Palette: "Oct 26"

Our own 26 colours, built around OctBot purple `#6066AE`. Every sprite uses only these. Each colour has a fixed one-character key, used in every sprite file (section 5), so a sprite can't use an off-palette colour.

| Ramp | Colours (dark → light), key |
|---|---|
| Ink (outlines, never pure black) | `#1E1A2E` **k** · `#3A3552` **K** |
| Oct purple | `#3D3F7A` **p** · `#6066AE` **P** · `#9A9FE0` **q** · `#D3D5F6` **Q** |
| Wood and sand | `#6B4128` **w** · `#A8693A` **W** · `#E0AD68` **s** · `#F6E2B3` **S** |
| Sea teal | `#163F52` **t** · `#1F7480` **T** · `#3BB7A8` **a** · `#A2E8D6` **A** |
| Leaf green | `#22472F` **g** · `#3C7F42` **G** · `#77BE55` **l** · `#C6E78C` **L** |
| Coral red | `#6E2235` **r** · `#C0424B` **R** · `#F2876A` **c** |
| Gold | `#C98A26` **y** · `#FFD95E` **Y** |
| Stone grey | `#565B70` **n** · `#999FB4` **N** · `#EEF0F8` **e** (highlight white) |

`.` is transparent. Swatch: `~/Desktop/octbot-palette.png`.

Why our own instead of Sweetie 16 or Resurrect 64: Sweetie 16 has no purple close to `#6066AE` and too few skin and wood tones for 250 items; Resurrect 64 is big enough that sprites drift apart. 26 colours gives every material a 3-shade ramp, and the brand purple is the centre of the set.

Rarity colours (frames and badges only, never inside a sprite): common `N`, uncommon `l`, rare `a`, epic `q`, legendary `Y`, mythic `c`.

## 2. Sprite rules

- **Sizes:** items, tools, crops, pets and UI icons 32×32; tiny badges (rarity, water drop, ping bell, lock) 16×16; the mascot and townsfolk portraits 64×64.
- **Outline:** 1 px, `k` on the outside edge; inner lines use the darkest shade of the material, not ink. Corners of the outline are trimmed where two outline pixels touch only diagonally ("pixel-perfect" lines, no doubled corners).
- **Light from the top left.** Highlights on top-left edges, shadows on bottom-right; one shade darker for the shadow side, never ink.
- **2–3 shades per material** from its ramp (e.g. salmon: `R` `c` `S`; quartz: `N` `e` `Q`). No new colours to fix a shade.
- **Shiny things get one highlight pixel** (`e`) on the top-left of the shape; gems get a 2-pixel glint.
- **No gradients, no anti-aliasing, no semi-transparent pixels.** Alpha is 0 or 1.
- **Dithering:** only as a 2-colour checker for big flat areas on 64×64 art and card backgrounds; never on 32×32 items.
- **Fill the box:** the silhouette uses at least 24 of the 32 pixels in its longest direction, with 1 px of clear margin on every side.
- **One readable silhouette:** if the sprite filled in solid ink still reads as the thing, it's right.

### Self-critique checklist (every sprite, before it's shown)
Rendered at 4×, then also at 22 px and 48 px (Discord emoji sizes):
1. Silhouette readable at 32 px?
2. Recognisable at 22 px (inline emoji)?
3. Too noisy? (more than ~6 colours on a 32×32 is a warning)
4. Consistent with its neighbours on the contact sheet (outline weight, light direction, how much of the box it fills)?
5. Only palette colours, no stray pixels, no doubled outline corners?

## 3. Font

- **Headings:** [Pixelify Sans](https://fonts.google.com/specimen/Pixelify+Sans) (SIL Open Font License 1.1, Copyright 2021 The Pixelify Sans Project Authors; checked in google/fonts `ofl/pixelifysans/OFL.txt`). Free for commercial use, can be bundled; the licence file ships next to the font in `assets/fonts/`.
- **Small labels** (numbers, timers, badges): [Silkscreen](https://fonts.google.com/specimen/Silkscreen) (also SIL OFL 1.1, checked in `ofl/silkscreen/OFL.txt`); its capitals read well at tiny sizes.
- **Body text in Discord** stays Discord's own font: only card images use the pixel fonts.
- Pixel fonts are drawn at the card's 1× pixel size and snapped to solid pixels (alpha 0 or 1) before the card is scaled up, so text is as crisp as the sprites.

## 4. UI kit

All in the palette, all 9-slice (corner, edge and centre pieces stretched without blurring):

| Piece | Size | Use |
|---|---|---|
| Wood panel | 24×24 slice, 6 px corners | Cards for land things: garden beds, inventory, profile |
| Stone panel | 24×24, 6 px corners | Mining, the collection book, locked things |
| Sea panel | 24×24, 6 px corners | Fishing, the tide pool, the map's sea |
| Header bar | 16 px tall slice | Card titles (purple `p`/`P`, `Q` highlight line) |
| Button / pill | 12 px tall slice | Status pills ("3 ready", "next in 12m") |
| Badges | 16×16 | Rarity gem, water drop, bell, lock, check, giant star |
| Progress bar | 6 px tall slice | Crop growth, XP |

Card backgrounds: a flat palette colour with a sparse 2-colour tile pattern (e.g. grass tufts, waves), never a gradient.

## 5. Pipeline

- **Sprites:** `assets/sprites/<group>/<name>.txt`. Plain text: one header line (`32x32`), then the grid, one character per pixel, keys from section 1:
  ```
  32x32
  ..........kkkk..................
  ........kkRRccSk................
  ```
- **Build:** `scripts/sprites/build.ts` checks every file (size, only known keys, no fully transparent rows/columns beyond the margin rule) and renders PNGs with nearest-neighbour scaling at 1×, 2× and 4× (`assets/sprites/out/<name>@1x.png`, `@2x`, `@4x`). It fails the build on an unknown key, so a sprite can't leave the palette.
- **Variants are generated, not drawn:** shiny = palette remap (each ramp shifted one hue step) plus a 3-pixel sparkle; wilted crop = remap to the brown/grey ramp and a 2 px droop; locked/silhouette = every opaque pixel to `K`; UI icon colours (brand, grey, white) = remap of a 1-colour icon.
- **Cards** are composed at 1× (e.g. 240×170 for `/garden`) from sprites, 9-slice panels and snapped pixel text, then scaled 4× with nearest-neighbour. No canvas shapes or gradients.
- **Review loop:** render 4× → look → run the checklist (section 2) → fix → repeat. Contact sheets (`scripts/sprites/sheet.ts`) show a group side by side at 4× and at 22 px, so consistency is checked as a set. You only see sprites that have passed.

## 6. Art swap: everything we render, and how it changes in one go

### What we render today
| Set | Count | Today | Pixel version |
|---|---|---|---|
| Items (base) | 250 ids | game-icons in a rarity frame, `.emoji`/`.card`/`.silhouette` PNG | **216 sprites to draw**: 36 fish, 56 materials (25 gems and minerals, 29 animals, Earthworm, Bottle Cap), 72 collectibles (bugs, relics, fossils, loot), 28 crops (incl. 4 tide, 8 hybrids), 8 consumables, 6 crates, and 8 resources (Ore, Crystal, Scales, Shells, Hide, Bone, Clay, Wood; the Fine/Flawless grades are a badge, not a new sprite), plus 2 seed templates (packet, spore pouch) with the crop's 16×16 badge on top for the 20 seeds |
| Shiny items | 186 | tinted frame | generated (palette remap + sparkle) |
| Tools | 22 | game-icons | 4 base sprites (pickaxe, rod, weapon, shovel) × tier remaps; the top 2 tiers of each get their own sprite (≈12 drawn) |
| Pets | 4 | game-icons | 4 sprites, 32×32 |
| UI icons | 97 × 3 colours | game-icons | 97 16×16 sprites, colours generated |
| Garden art | 7 (seed, sprout, leafy, tide sprout, tide leafy, lock, drop) | game-icons | 7 sprites (stages at 32×32, lock and drop as 16×16 badges) |
| Cards | 5 (rank, profile, level up, book page, garden) | canvas shapes + Poppins | rebuilt from sprites + UI kit + pixel font |
| Cosmetics | 68 (backgrounds, frames, themes) | canvas-drawn | recoloured to the palette; the background art redrawn as tile patterns (separate pass) |
| New for the RPG | Oct (64×64), 5 portraits (64×64), island map | none | drawn in the pilot / Phase 1 art pass |

### How the swap works (one switch, no half-swapped state)
1. **One mapping file:** `assets/sprites/map.json`: item id → sprite name (+ variant: shiny, wilted, tier remap). Tools, pets, UI icons and garden stages are in the same file. The build refuses to finish if any id in `items.ts`, `tools.ts`, `pets.ts` or `icons.ts` has no entry, so nothing ships half-done.
2. **Same output files as today:** the build writes `assets/items/<id>.emoji.png` (128 px: the 32×32 sprite at 4×, so Discord's downscale to 48/22 px stays sharp-ish), `.card.png` (4×), `.silhouette.png`, `.wilted.png`, `assets/garden/*.png`, `assets/icons/*.png`. The cards and `syncItemArt` don't change.
3. **Emoji upload is automatic:** `syncItemArt` names emoji `it_<id>_<hash>`; every changed PNG gets a new hash, so the next deploy uploads all ~460 new emoji and removes the old ones (the app limit is 2,000, so old and new fit side by side during the swap).
4. **One release:** all sets switch in one deploy, after a full contact sheet is approved.

### What a bought pack would need to include
In case you pick a pack instead (or to fill gaps): **32×32 sprites** (or 16×16 that scale cleanly) covering 36 fish (incl. octopus, kraken, whale, sea dragon), 25 gems and minerals, 29 land animals, 28 crops (incl. kelp, coral, pearl oyster, mushroom, lotus), about 30 bugs, about 40 relics/fossils/treasures (bones, skulls, vases, coins, crown, chest, map, ring, watch), ores and 8 raw materials, 6 crates or chests, 8 potions/boosts, 4 tool types with tier variants, 4 pets, ~100 UI icons, 9-slice panels and a licence that allows commercial use and redistribution inside a bot. Most packs cover fish, gems, crops and potions; animals, bugs and fossils are where they run short, so we'd draw those ourselves in the same palette.
