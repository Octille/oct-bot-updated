# Adventures (`/adventure`)

**Approved 2026-12-06 and built** (owner's decisions: Sable guides the Ruins, `/dig` comments included; Old Grit keeps the Caves and can cameo anywhere else; `/adventure` is the run, the townsfolk stay in `/menu`; gathering coins 96% → 94%; Share kept). The balance pass changed the first draft's numbers; they're marked *tuned* below.

A short run in one open area of Oct's Island: 3–5 scenes, each a line or two from that region's townsperson and 2–3 choices. Under two minutes from start to loot. It's the fun way to play an area, not the best farm: per minute it pays about what the activity pays, it has its own 30-minute cooldown, and the budget below keeps the late-game income guard where it is.

**Sources checked:** `docs/RPG-PHASE1.md` (the map, the townsfolk and their voices; `/adventure` was planned there as Phase 3's name for a townsfolk-and-events hub), `docs/ECONOMY-REWORK.md` 2.1–2.3 (skills, areas, materials, expected earnings), `BALANCE.md` (per-hour and daily income, the +32% late-game guard). There is no separate RPG roadmap or "Adventures pillar" document in the repo or `~/octbot`; this design follows the owner's brief (2026-12-06).

## 1. Flow

1. **Start from `/map`.** The map gets an **Adventure** button (blue when ready, grey "Adventure · 12m" on cooldown). It opens a picker: one menu of your open areas with region dots (the last area you went to is pre-selected) and **Set off**. `/adventure` (a command again, when this ships) opens the same picker.
2. **Steps.** Areas 1–2 have 3 steps, areas 3–4 have 4, area 5 has 5. Each step is one message edit: the result of your last choice at the top, then the scene (the guide's portrait in the title and the corner, their line as a quote), then the choice buttons. The grey line under the scene explains Safe and Risky on scene 1 only; after that it's a countdown ("Choose in 1 minute", a Discord timestamp). Each choice resolves at once, and a second click on the same step is ignored.
3. **Choices.** Every scene has **Safe** (grey) and **Risky** (blue). Two of each region's five scenes also have the **guide's trick** (blue, with their portrait). Rare events can add a fourth option (a cameo's offer, or "Add to wishlist").
4. **End.** After the last step: the loot summary (finds with their pixel emoji, materials, coins, skill and adventurer XP), the best find's picture in the corner, and **Share** (blue), **<Fish/Mine/Hunt/Dig> here** and **Map** (grey), plus **Add to wishlist** (green) when a lore page turned up. The next run's time is the last line; there's no disabled "Again" button.
5. **Walking away.** A step waits 90 seconds. If you don't choose, the run ends there ("The trail went cold", with the next run's time) and you keep everything found so far; the cooldown still applies.
6. **Private or public:** the run is a private reply, like the journal; the loot summary has a **Share** button that posts it publicly (one line and the best find), so a big find can still be shown off.

**Guides:** **Marlo** on the Coast (fishing areas), **Old Grit** in the Caves (mining), **Wren** in the Wilds (hunting), **Sable** in the Ruins (digging). The story voice on `/dig` results is Sable's too (new lines in his voice).

**Needs:** adventurer level 3 (like the garden: new players learn the activities first), the area open (skill level and tool tier, as `/map` says) and that region's tool. A run wears the tool once, like one use of the activity.

## 2. Rewards

Every number scales with the area, so a run at the Abyss is worth more than one at the Pond, like the activity.

### Per step

| Choice | Chance | Reward |
|---|---|---|
| **Safe** | always | 1–2 materials of the region (graded by area, as the activity's) + a few coins: ₪20 / 40 / 60 / 90 / 130 (areas 1–5) |
| **Risky** | 30% (*tuned*, was 55%) | one find from the area's table (the same roll as the activity there, with +0.25 rarity luck: the risk pays). In the Caves a find is a gem 25% of the time, like `/mine`, otherwise an ore pocket (two rolls of materials) |
| | 70% | nothing (a short line says why: the gull won, the cave was rude) |
| **Guide's trick** (once a run, on the first trick scene drawn) | always | one find from the area's table (*tuned*: a plain find, was "uncommon or better"), + 1 material. Caves: gem 25%, else an ore pocket |
| **Skill XP** | each step | half the activity's XP per action (fish 15, hunt 20, mine 25, dig 25), +50% for a rare find, +150% for epic or better |

### Per run

| Event | Chance per run | What happens |
|---|---|---|
| **Finishing** | always | +10 adventurer XP |
| **Shiny** | the area's shiny odds (1/256 → 1/128) on each find | the find is shiny; the summary says so first |
| **Lore page** | 5% (once a run) | "A torn page…": the lore line of a book item from this area you haven't found, with **Add to wishlist** (if there's room). No coins. |
| **Cameo** | 10% (once a run) | another townsperson passes by (never the guide) with their own offer (section 4). It replaces that step's Risky button. |

### Balance (*tuned*, BALANCE.md "Adventures")

Expected value of a run (coins, finds and materials at their sell price) for a player who picks Risky half the time and takes the trick when offered (`expectedRunValue` in `src/game/adventure.ts`):

| Area | Coast | Caves | Wilds | Ruins |
|---|---|---|---|---|
| 1 (3 scenes) | ₪425 | ₪402 | ₪302 | ₪468 |
| 2 (3 scenes) | ₪467 | ₪398 | ₪338 | ₪509 |
| 3 (4 scenes) | ₪638 | ₪683 | ₪478 | ₪686 |
| 5 (5 scenes) | ₪963 | ₪1,273 | ₪779 | ₪1,012 |

- **About one action of the activity per run** (0.5–1.7×: from level 15 on, 0.5–1×; early Wilds runs are the highest because an early hunt is cheap), for about the time two actions take to click. The 30-minute cooldown means at most 2 runs an hour, so an hour of adventures can never beat an hour of the activity (test).
- **Daily, 3 runs:** ₪1,284 (level 5, 1.6% of daily income), ₪1,864 (level 15, 1.3%), ₪3,020 (level 35, 1.1%). Not modelled before level 3.
- **Paid for out of gathering:** `GATHER_PAY` 0.96 → 0.94. The late-game guard lands at **+31.8%** (level 15) and **+31.8%** (level 35) vs 2a, under the +32% cap. The first draft (55% Risky, an uncommon-or-better trick in 2 of 5 scenes, a gem on every Caves find) was about twice this and broke the cap.
- **No coin multipliers, no new items:** finds come from the area tables that already exist, so the book, the wishlist and sell prices don't change.

## 3. Scenes (5 per region)

S = Safe, R = Risky, T = the guide's trick. The risky line in brackets is what's said when it fails.

### The Coast · Marlo (fishing areas)

1. **Tide's out.** Marlo: *"Tide's out. Rock pools full of things that didn't read the timetable."*
   S: Poke the pools · R: Wade to the far rocks *(You're soaked. The rocks were further than they looked.)*
2. **The gull.** Marlo: *"That gull's got a fish bigger than its opinion of itself. Your move."*
   S: Let it have it · R: Grab the fish *(The gull keeps the fish and your dignity.)* · **T: Toss it a sardine** (*"Old trade. Gull gets a snack, you get the good one."*)
3. **The wreck.** Marlo: *"Half a rowboat, belly up. Somebody's bad day. Could be your good one."*
   S: Look under the seat · R: Pry the hull open *(Just barnacles. Angry barnacles.)*
4. **The shoal.** Marlo: *"Shoal coming in, silver as a new coin. Cast now or forever hold your bait."*
   S: Cast where it's calm · R: Cast into the middle *(Line's a bird's nest. Happens to the best. Mostly to you.)* · **T: Do what Marlo does** (*"Watch my wrist. No, my wrist. That's my elbow."*)
5. **Fog bank.** Marlo: *"Fog's rolling in. I've lost better boats than yours in that."*
   S: Head back along the shore · R: Row into the fog *(You row in a circle. Marlo times it.)*

### The Caves · Old Grit (mining areas)

1. **The narrow seam.** Old Grit: *"Narrow seam, wide pockets, my old dad said. Or wide seam. One of those."*
   S: Chip at the edge · R: Swing at the middle *(Rockfall. Small one. Your pride's the only casualty.)*
2. **The echo.** Old Grit: *"Shout in there. If the cave shouts back rude, it's hollow."*
   S: Tap the wall · R: Shout *(The cave was rude. Nothing in it but attitude.)* · **T: Let Grit listen** (*"Eh? No, louder. There. Hollow as my teeth."*)
3. **The glow.** Old Grit: *"Rocks don't glow unless they've got a reason. Or a fever."*
   S: Mark it for later · R: Reach into the crack *(Singed fingers. The glow was a beetle.)*
4. **The old cart.** Old Grit: *"That cart's been down here longer than me. Almost."*
   S: Search the cart · R: Ride it down the old rails *(The rails end. You don't, luckily.)* · **T: Push, don't ride** (*"Riding's for folk who like hospitals."*)
5. **The drip.** Old Grit: *"Water's dripping up. That's magic, or I've been down here too long. Both, likely."*
   S: Leave it be · R: Follow the drip *(It leads to a puddle. A very ordinary puddle.)*

### The Wilds · Wren (hunting areas)

1. **Tracks.** Wren: *"Fresh tracks. Big. Walk quiet."*
   S: Follow at a distance · R: Close the gap *(It heard you. Everything heard you.)*
2. **The bramble.** Wren: *"Something's caught in there. Free it, or don't."*
   S: Cut it loose · R: Reach in bare-handed *(Thorns. Lots of them. Nothing else.)* · **T: Hold still, like Wren** (*"Hold still. It'll stop thrashing. Then it's yours."*)
3. **The clearing.** Wren: *"Clearing ahead. Too quiet. I like it."*
   S: Go round the edge · R: Cross the middle *(Every bird in the clearing leaves at once. So does everything else.)*
4. **The high nest.** Wren: *"Feathers up there worth more than your boots."*
   S: Gather what's fallen · R: Climb *(The branch had other plans.)* · **T: Watch the parent, not the nest** (*"It'll show you where it hides the good stuff. Parents do."*)
5. **Rain coming.** Wren: *"Rain's coming. Animals know first. Watch which way they run."*
   S: Take shelter · R: Run with them *(You run. They run faster. Rain wins.)*

### The Ruins · Sable (digging areas)

1. **The loose tile.** Sable: *"That tile's been lifted before. Someone wanted it found. Or didn't."*
   S: Brush around it · R: Lift it *(Empty. Someone did want it found. By someone else.)*
2. **The statue.** Sable: *"She's pointing. Statues rarely point at nothing. Rarely."*
   S: Dig at her feet · R: Follow the finger *(She was pointing at a pigeon.)* · **T: Ask Sable** (*"I knew the fellow who carved her. Let's just say he left. Quickly."*)
3. **The locked door.** Sable: *"A door. Locked. I didn't say I'd open it. I said I know how."*
   S: Check the frame · R: Force it *(It opens onto a wall. Some doors are jokes.)* · **T: "Allow me."** (*"Don't watch. It ruins the magic."*)
4. **The groaning ceiling.** Sable: *"The ceiling's thinking about it. Let's not be here when it decides."*
   S: Grab what's near and go · R: One more dig *(Dust everywhere. You leave with a cough and nothing else.)*
5. **Fresh footprints.** Sable: *"Footprints. Fresh. We're not the first here. Just the best."*
   S: Dig where they didn't · R: Dig where they did, deeper *(They got there first. They took the lot.)*

## 4. Cameos (10% of runs, never the guide)

| Who | Line | Offer (replaces Risky this step) |
|---|---|---|
| Oct | *"Oh! You're adventuring! Can I come? I'll be quiet. I'm never quiet."* | **Bring Oct along**: +1 step this run, with a guaranteed Safe reward on it |
| Marlo | *"Fancy a trade? Your smallest find for one of my fish. Don't make it weird."* | **Trade with Marlo**: swap your lowest find this run for a fish one rarity up (if you have a find) |
| Old Grit | *"Eh? Is this the Caves? Doesn't matter. Found this in my boot."* | **Take it**: a gem from your best open Caves area, common to rare |
| Wren | *"Saw you from the treeline. You walk loud. Here."* | **Take it**: an animal find from your best open Wilds area, common to rare |
| Sable | *"A small favour, between friends. Hold this. Don't open it."* | **Hold it**: a crime-only loot roll (Stolen Watch tier, the same odds as a /crime success) |

## 5. Rare events: the lore page

5% of runs, once: *"A torn page, wedged in the rocks: 'Said to grant one wish. Mostly people wish for more koi.'"* The page turns up somewhere that fits the region: wedged in the rocks (Coast), tucked in a crack (Caves), caught in a bramble (Wilds), under a loose stone (Ruins). The page is the lore line of a book item from this area that you haven't found (rare or better, so it has lore). **Add to wishlist** puts it on your wishlist if you have room (max 5). It gives no coins; it's a hint.

**Closing lines** (the loot summary, in each guide's voice): Marlo *"Decent haul. I'd have got more. You did all right, mind. Don't tell anyone I said that."* · Old Grit *"Eh? Done already? In my day an outing took a week."* · Wren *"Good. You walked quieter at the end."* · Sable *"Pleasure doing business. We should do this again. Quietly."*

## 6. What's stored

New profile fields only: the adventure cooldown and counters (`stats.adventures`, per-region counts for achievements later). A run in progress lives in memory (90 s per step), never in the database. Usage events: `adventure.start.<area>`, `adventure.choice.<safe|risky|trick|cameo>`, `adventure.done`, `adventure.share`. All game data, covered by the current privacy policy.

## 7. Open questions for the owner

1. **Sable in the Ruins:** keep the `/dig` story voice as Old Grit, or move it to Sable as well?
2. **`/adventure`'s meaning:** RPG Phase 1 planned it as a townsfolk-and-events hub. With this design it's the run; the townsfolk stay in `/menu › Quests & townsfolk`. OK?
3. **The guard:** pay for adventures with `GATHER_PAY` 0.96 → 0.94 (recommended), or raise the late-game cap to +34% instead?
4. **Share button:** a public post of the loot summary (one line + best find). Keep, or private only?
