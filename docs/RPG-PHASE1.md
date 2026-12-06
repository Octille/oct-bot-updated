# RPG Phase 1: "The island"

Oct's Island is a cosy seaside RPG frame around what OctBot already has. Every server is a town on the island; the 20 areas are its regions; five townsfolk give the activities a voice. Phase 1 adds no new coins: quest rewards are recipes, titles and shortcuts (BALANCE.md caps hold). Season 1 (Dec 10) and the winter event (Dec 18) are not touched.

Map mockup: `~/Desktop/octbot-map-mockup.png` (Minimal garden style, game-icons.net only).

**Built 2026-12-06 (non-visual parts, owner's decision):** quest chains (approved dialogue), prologue, story voice, lore, journal, wishlist, adventurer-level rename, usage events. Not built yet: the command folds (re-proposed after 30 days of usage data). Differences from the plan:
- `/map` is text for now (the four regions, locks, and a "Go to…" menu per region that starts the activity in that area). No raid marker on it yet: the raid is a journal goal.
- `/adventure`, `/map` and the journal use the existing menu screens (embed text, private), not Components V2: a Components V2 message can't switch back to the embed screens the journal links to.
- Wishlist: marked with `/collection wish:`. A find says "⭐ On your wishlist!" on the result itself, and the journal has a Wishlist section (where each one turns up, and "in the shop today" when the merchant stocks it). No DMs (owner's decision).
- **The map and portraits shipped 2026-12-06 (owner-approved mockups):** `/map` shows the pixel card (`src/lib/pixelMap.ts`: one soft fog layer per region that lifts round open areas, one next-unlock badge per region, pins in the region colours, a red pin on the last area you went to, the adventurer level in the banner) right under the title, then one line per region (open areas in bold, "Next: …") and the Go menus. The townsfolk have pixel portraits (`scripts/sprites/folk.py`, emoji `it_npc_<id>`) in quest titles, dialogue, the quest thumbnail, the journal and their buttons. `/map` is a command again.
- `/adventure` is hidden from Discord (`hidden: true`): it's Phase 3's name. Both still open from buttons (Oct's last step, the journal); the townsfolk live under /menu › Quests & townsfolk › Townsfolk. Oct's last step reads "Open the island map".
- Oct's last step (open `/map`) is open to everyone who's past getting started, veterans included.

## 1. What gets built

| Piece | What it is |
|---|---|
| `/map` | A rendered "Oct's Island" card: 4 regions (Coast = fishing, Caves = mining, Wilds = hunting, Ruins = digging), 5 areas each. Open areas in the region colour; locked ones fogged with a lock and the level they need. This week's raid or event as a gold marker on its area. Your town (server name) in the middle, townsfolk along the bottom with their quest progress. Under the card: a "Go to…" menu of your open areas (by region) that starts that activity with the area picked (Discord images can't be tapped). |
| Townsfolk | Oct (guide), Marlo (fishmonger), Old Grit (miner and digger), Wren (hunter), Sable (fixer). Portraits: game-icons.net on a coloured circle (`octopus`, `lucky-fisherman`, `dwarf-face`, `robin-hood-hat`, `hood`). One 5-step chain each (section 2). Talking to them opens a private reply. |
| Prologue | Oct's chain is the existing getting-started steps, retold as Oct's welcome. Same steps, same rewards; step 5 (open `/map`) adds a title, no coins. Players who already finished getting started start with it complete. |
| Story voice | On every activity result, one short line from that area's townsperson (Coast: Marlo, Caves and Ruins: Old Grit, Wilds: Wren, crime: Sable), rotating through 3 lines per area (60 lines; samples in section 4). |
| Lore | One line per rare-or-better book item (about 100), shown on the book page and in `/iteminfo` (samples in section 4). Hybrids stay "???" until found. |
| Journal (`/menu`) | Today's goals, each one tap away: quests to claim, ready crops, pet back, daily and weekly, this week's raid, an event, the next townsfolk step, a wishlist item now in reach. Replaces the current hub screen. |
| Adventurer level | "Account level" becomes "adventurer level" in all copy (profile card, level-up messages, shop and unlock text, help, website handoff). Code and data names stay the same. |
| Book wishlist | Mark up to 5 missing items in `/collection`. You get a ping (one of the 3 reminder DMs a day; Off button) when one turns up: in the shop's daily rotation, in a server drop, or when you pick an area where it can be found (then it's a line on the result, not a DM). |
| Private replies | Quest dialogue, the journal and the wishlist are always private replies. Activity results stay public as today. |
| Commands | The RPG adds at most `/map`, `/town` and `/adventure` (section 5); everything else opens from journal buttons. |
| Usage counter | `map.open`, `map.go.<area>`, `quest.talk.<npc>`, `quest.step.<npc>.<n>`, `quest.done.<npc>`, `journal.open`, `journal.tap.<goal>`, `wishlist.add`, `wishlist.ping`. Numbers only. |

**Data:** new profile fields only (quest progress per townsperson, wishlist ids, prologue flag). Nothing is rewritten, so no migration; a backup is still taken before the deploy. The wishlist is game data in your profile and its pings are reminder DMs you asked for; both are covered by the current privacy policy (checked before building).

## 2. Quest chains (all dialogue)

Each step: what to do, what the townsperson says when you start it, and what they say when it's done. Progress counts from when the step starts.

### Oct, the guide (the prologue: "Welcome to Oct's Island")
Warm, curious, a little silly. Talks with all eight arms.

| # | Do | Start | Done |
|---|---|---|---|
| 1 | `/work` once | "Welcome ashore! I'm Oct: eight arms, one job, and that job is you. First, let's earn you some shells. Try `/work`." | "Look at you, gainfully employed! The fish market will be thrilled." |
| 2 | Catch a fish | "The water here is friendly. Mostly. Cast a line with `/fish` and tell me what bites." | "A real fish! I'd hug you, but I'd get you wet." |
| 3 | Claim `/daily` | "The island leaves a little something at your door every day. Open it with `/daily`, and come back tomorrow for more." | "Every day you come back, it gets a bit better. That's island life." |
| 4 | Buy something in `/shop` | "Market day! Spend a few shells in `/shop`. A good tool, a snack, I won't judge." | "Spending like a local already. I'm so proud I could ink." |
| 5 | Open `/map` | "Here's the whole island. The fog clears as your skills grow. Marlo, Grit, Wren and Sable want to meet you." | "That's everyone! The island's yours now. I'll be around, probably under something." |

### Marlo, the fishmonger (Coast)
Gruff, brisk, secretly soft. Talks like he's haggling.

| # | Do | Start | Done |
|---|---|---|---|
| 1 | Catch 5 fish | "You're the one Oct won't stop talking about? Bring me five fish. Any fish. I'm not fussy. I'm a little fussy." | "Five. Not bad, not great. The sea's got a long memory, kid." |
| 2 | Catch a rare-or-better fish | "Sardines pay the rent. Rare ones pay for the boat. Get me something with a bit of shine on it." | "Now that's worth weighing. Don't tell the gulls." |
| 3 | Fish in the River (Fishing 10) | "River's running fast this week. Eels, pike, the odd sturgeon. Get your Fishing up and go see." | "Smell that? Fresh water and opportunity." |
| 4 | Fill 12 Fish page entries | "A fishmonger who doesn't know his fish is just a man with a bucket. Twelve pages in that book of yours." | "Twelve. You're starting to know the difference between a carp and a catastrophe." |
| 5 | Catch something at the Reef (Fishing 20) | "Past the breakers there's a reef. Colours you won't believe. Bring me proof and I'll show you the old trick." | "Hah! You've got salt in you after all. Here, this is how my father tied his lines." |

### Old Grit, the miner (Caves and Ruins)
Ancient, slow, speaks in rock proverbs, conveniently hard of hearing.

| # | Do | Start | Done |
|---|---|---|---|
| 1 | Mine 5 times | "Eh? Speak up. Oh, you want to dig. Everyone wants to dig. Swing a pick five times and come back with your arms on." | "Arms still attached. Good start. Most don't manage that." |
| 2 | Find a gem | "A rock's a rock till it sparkles. Find me a gem and I'll tell you where the good ones sleep." | "There. See how it catches the light? That's the island saying hello." |
| 3 | Dig up a treasure | "The ground keeps what people drop. Coins, keys, the odd crown. Dig till it gives you something back." | "Somebody lost that. Now somebody found it. That's the whole job, really." |
| 4 | Mine in the Copper Caves (Mining 10) | "Green walls, warm air. The Copper Caves remember my grandfather's pick. Go and listen." | "You heard it too? The tapping? ...No? Must be my ears." |
| 5 | Find a fossil in the Desert Ruins (Digging 20) | "Bones in the sand older than this island's name. Bring me one and we're square." | "Old as me, nearly. Keep the lantern lit, rockhound. You've earned it." |

### Wren, the hunter (Wilds)
Quiet, sharp, few words, dry humour. Respects the animals more than people.

| # | Do | Start | Done |
|---|---|---|---|
| 1 | Hunt 3 times | "Quiet. You'll scare them. ...Three hunts. Then we talk." | "Better. Still loud." |
| 2 | Hit a hunt in under 1 second | "Fast hands are fine. Fast eyes are better. Under a second. Show me." | "There it is. Don't let it go to your head." |
| 3 | Catch an uncommon-or-better animal | "The meadow isn't just rabbits. Look closer." | "See? It was always there. You just hadn't looked." |
| 4 | Hunt in the Forest (Hunting 10) | "Trees hide things. That's what trees are for. Go." | "You came back. Most people come back slower." |
| 5 | Find 10 different animals for your book | "Ten kinds. Then you'll know this island better than most who live on it." | "Ten. ...Good. Take this. You'll know what it's for." |

### Sable, the fixer (crime and heists)
Smooth, sly, talks in hints, never names anything directly.

| # | Do | Start | Done |
|---|---|---|---|
| 1 | Succeed at 3 crimes | "Relax. Nobody's watching. Well, nobody who'll talk. Three small jobs. Clean ones." | "Tidy. I like tidy." |
| 2 | Swipe a piece of crime loot | "Shiny little things go missing on this island all the time. Make one of them yours." | "Pretty. Don't wear it in town." |
| 3 | Join a heist | "Big jobs need a crew. Find one. Or start one; people follow confidence." | "See? Nobody asked any questions. That's the trick." |
| 4 | Get epic-or-better crime loot | "The good stuff isn't in pockets. It's behind glass." | "Oh, that one's going to be missed. Delightful." |
| 5 | Pull off a heist that pays out | "One last job. You know how it is. There's always one last job." | "You're good. Don't let it get around. Here: something only my friends get." |

## 3. Rewards (no new coins)

Each step gives skill XP in that townsperson's skill (Sable: adventurer XP only) and a little adventurer XP; the chain's last step gives a recipe, a title and a shortcut. Recipes are craft-only cosmetics (crafting is a coin sink), so income doesn't change. The prologue keeps today's getting-started rewards exactly.

| Townsperson | Steps 1–4 | Step 5 | Recipe (craft-only cosmetic) | Title | Shortcut |
|---|---|---|---|---|---|
| Oct | today's starter rewards: ₪1,000 · ₪1,500 · Common Crate · ₪2,000 | title only | none | *Islander* | Journal "Map" button |
| Marlo | +150 / 300 / 450 / 600 Fishing XP, +50 adventurer XP each | +800 Fishing XP | **Tidewater** background (₪60k + 15 Fine Scales + 15 Fine Shells) | *Marlo's Apprentice* | "Go fishing: <best open area>" in the journal |
| Old Grit | same, Mining XP (step 3 Digging) | +800 Digging XP | **Lantern-lit** avatar frame (₪60k + 20 Fine Ore + 10 Fine Crystal) | *Rockhound* | "Go mining / digging: <best area>" |
| Wren | same, Hunting XP | +800 Hunting XP | **Feathered** avatar frame (₪60k + 15 Fine Hide + 15 Fine Bone) | *Trailwise* | "Go hunting: <best area>" |
| Sable | +100 / 150 / 200 / 300 adventurer XP | +500 adventurer XP | **Velvet** theme (₪60k + 10 Flawless Crystal) | *Sable's Contact* | "Plan a heist" in the journal |

Skill XP total per chain: 2,300 (about 4 hours of that activity: a head start, not a skip; the area gates still apply). Coins added: ₪0 beyond the existing starter.

## 4. Story voice and lore (samples; the full set is written at build)

Story voice, one sample per area (3 per area at build, rotating):

| Area | Line |
|---|---|
| Pond | Marlo: "Pond fish are lazy. Like my cousin." |
| River | Marlo: "Fast water, fast fish. Keep your thumb on the line." |
| Reef | Marlo: "Mind the coral. It bites back." |
| Deep Sea | Marlo: "Down there the fish have teeth on their teeth." |
| Abyss | Marlo: "Don't look down too long. Something might look up." |
| Quarry | Old Grit: "Honest rock. Doesn't lie, doesn't give much." |
| Copper Caves | Old Grit: "Green walls mean copper. Or moss. Lick it to check. Don't." |
| Crystal Grotto | Old Grit: "Sing in here and the walls sing back." |
| Magma Depths | Old Grit: "Hot enough to cook breakfast. I have." |
| Void Rift | Old Grit: "Rocks shouldn't float. These do. I don't ask." |
| Meadow | Wren: "Easy ground. Don't get used to it." |
| Forest | Wren: "Listen for the quiet. That's where they are." |
| Tundra | Wren: "Tracks last forever in snow. So do mistakes." |
| Jungle | Wren: "Everything here is watching you. Watch back." |
| Badlands | Wren: "Thunder, no rain. Something's coming." |
| Beach | Old Grit: "Every tide brings something. Mostly bottles." |
| Old Town | Old Grit: "My first girlfriend lost a ring here. Still looking." |
| Desert Ruins | Old Grit: "Kings built this. Sand won." |
| Glacier | Old Grit: "Ice keeps secrets better than people." |
| Sunken City | Old Grit: "Drained for one tide. Dig fast, swim faster." |

Lore samples (rare or better book items):
- **Sturgeon:** "Older than the river it swims in. Marlo swears one winked at him."
- **Golden Koi:** "Said to grant one wish. Mostly people wish for more koi."
- **Oct's Eye:** "It looks back. Old Grit keeps his covered with a sock."
- **The Mona Octa:** "Eight arms, one smile. Nobody remembers who painted it. Sable might."
- **Thunderbird:** "When it flies, the Badlands get weather. When it lands, they get quiet."

## 5. Simplifying commands

**The data is thin:** the usage counter started on 2 December, so this is **5 days** of production use, not 30 (79 commands, 104 uses outside music). Treat these as a direction, and re-check after 30 days before removing anything heavily used.

| 5-day uses | Commands |
|---|---|
| 124 | `/play` |
| 15–35 | `/music` 35, `/blackjack` 27, `/tts` 24, `/join` 15 |
| 6–11 | `/fish` 11, `/beg` 11, `/mine` 9, `/work` 8, `/balance` 7, `/daily` 7, `/search` 7, `/coinflip` 7, `/hunt` 6, `/dig` 6, `/crime` 6, `/inventory` 6, `/garden` 6 |
| 2–4 | `/menu` 4, `/help` 4, `/weekly` 3, `/karaoke` 3, `/purge` 3, `/settings` 3, `/dashboard` 2, `/leave` 2, `/lyrics` 2, `/vote` 2, `/rank` 2, `/profile` 2, `/levels` 2, `/leaderboard` 2 |
| 1 | `/ping`, `/avatar`, `/serverinfo`, `/feedback`, `/bank`, `/collection`, `/ban`, `/kick`, `/slots`, `/eco` |
| 0 | `/afk`, `/userinfo`, `/winter`, `/streak`, `/job`, `/fishdex`, `/tools`, `/bail`, `/iteminfo`, `/craft`, `/sell`, `/use`, `/shop`, `/buy`, `/cosmetics`, `/quests`, `/pet`, `/business`, `/raid`, `/season`, `/unban`, `/timeout`, `/untimeout`, `/warn`, `/warnings`, `/achievements`, `/prestige`, `/casino`, `/highlow`, `/roulette`, `/crash`, `/rob`, `/heist`, `/duel`, `/trade`, `/give`, `/gift`, `/rolepanel` |

**Proposed folds** (each folded command answers "This moved to /x" with a button for two weeks, then goes):

| Fold | Into | Why |
|---|---|---|
| `/quests`, `/raid`, `/season`, `/winter` (after Jan 2) | `/menu` (the journal) and `/adventure` | Today's goals and this week's events in one place |
| `/streak` | `/daily` | Same screen |
| `/job` | `/work` | Job switching is a button on the work result |
| `/bank` | `/balance` | Deposit/withdraw buttons already there |
| `/fishdex` | `/collection` (Fish page) | The fishdex is the Fish page |
| `/tools`, `/buy` | `/shop` | Tools and buying live in the shop |
| `/iteminfo`, `/sell`, `/use` | `/inventory` (item screen) | Same actions, one place; `/inventory item:` option keeps the shortcut |
| `/cosmetics`, `/achievements`, `/prestige` | `/profile` (buttons) | All about you |
| `/avatar`, `/userinfo` | `/profile` | Same person |
| `/serverinfo` | `/town` | The server is your town |
| `/pet`, `/business`, `/garden`, `/craft` | `/town` buttons, and journal goals | Your home on the island (keep `/garden` as a command if it stays in the top 15 after 30 days) |
| `/duel`, `/trade`, `/give`, `/gift` | `/town` (with a user option) and `/give` (coins or items in one) | Social things happen in town |
| `/rob`, `/heist`, `/bail` | `/crime` (Sable's corner: rob, plan a heist, jail) | Sable's domain |
| `/slots`, `/highlow`, `/roulette`, `/crash` | `/casino` (game picker); keep `/blackjack` and `/coinflip` | Only blackjack and coinflip are used |
| `/ping` | `/help` → About | Rarely needed |

Kept as they are: music and TTS (`/play`, `/music`, `/tts`, `/join`, `/leave`, `/lyrics`, `/karaoke`), activities (`/fish`, `/mine`, `/hunt`, `/dig`, `/work`, `/beg`, `/search`, `/crime`, `/daily`, `/weekly`), `/menu`, `/inventory`, `/shop`, `/collection`, `/profile`, `/rank`, `/leaderboard`, `/levels`, `/help`, `/vote`, `/feedback`, `/afk`, moderation (`/ban`, `/unban`, `/kick`, `/timeout`, `/untimeout`, `/warn`, `/warnings`, `/purge`), admin (`/settings`, `/dashboard`, `/rolepanel`, `/eco`).

**Result:** 79 commands → about 46, of which 3 are new (`/map`, `/town`, `/adventure`).
- `/town`: your server as a town: who's here, the town's raid and goal, the social actions.
- `/adventure`: the townsfolk and their quests, this week's events.

## 6. Releases

1. **Map, journal, adventurer level:** `/map` card and "Go to…", `/menu` as the journal, the rename. Contact sheet for the area icons and portraits before upload.
2. **Townsfolk:** the 5 chains (dialogue above), the prologue, story voice, `/adventure`.
3. **Lore, wishlist, folds:** lore lines, the wishlist and its pings, `/town`, and the command folds (after a 30-day look at the usage counter).

Each release: full suite, deploy, what to test.
