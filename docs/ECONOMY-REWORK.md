# Economy rework (design, not built)

Status: **roadmap approved; Phase 1 ("get players in", section 13) being built** (2026-12-05): releases 1 (usage counter) and 2 (first run, welcome back) are live. The winter event (Dec 18 → Jan 2) and Season 1 timing are not touched.

Rules that don't change: premium never sells coins, crates, odds or casino chances; coins have no real value; every new coin source gets a sink; nothing a player owns today is lost.

---

## 1. Data report (production, 2026-12-05)

Read-only aggregation over `transactions` (every coin and item change, with its source), `economy_snapshots` (daily totals) and `players`. Counts and sums only, no user data. The relaunch was 2026-11-26, nine days ago.

**Read this first: there's very little economy activity to measure.**

| | |
|---|---|
| Profiles | 451 (446 converted from the original bot, 5 created since) |
| Active in the last 7 days | **8 players** |
| New players since the relaunch with any logged economy action | **2** |
| Logged actions in 30 days (excluding the migration itself) | **~250** |

The numbers below are real, but far too small to tune against. The main finding is about reach, not balance: **the economy isn't being played yet.** Most use of the bot is music and TTS, which this report can't see.

### 1.1 Economy commands, last 30 days (by logged coin/item changes)

Only commands that change coins or items are counted. `/profile`, `/inventory`, `/help`, `/menu` and other read-only commands leave no record, so they're missing here.

| Most used | Actions | Players |
|---|---|---|
| Blackjack (bets + payouts) | 52 | 4 |
| Business collect | 36 | 1 |
| Slots | 29 | 2 |
| Achievements (rewards) | 29 | 7 |
| Coinflip | 20 | 1 |
| Fish | 11 | 2 |
| Beg | 9 | 3 |
| Sell | 8 | 1 |
| Open crate | 8 | 1 |
| Mine | 7 | 3 |

| Least used (1–3 actions in 30 days) |
|---|
| Hunt (1), crime (1 + 2 fines), bail (1), shop buy (1), search (2), weekly (3), crash (3), tool buys (5) |
| **Never used:** pets, trade, give, duel, rob, heist, quests rewards, drops (2 grabs), raids, roulette, high-low |

Gambling is about 40% of all logged actions, by 4 players. The gathering loop (work, mine, fish, hunt, dig) is about 15%.

### 1.2 Return rates since the relaunch

"Came back" = any logged action on a later UTC day, at least N days after their first.

| Group | Day 1 | Day 7 | Day 30 |
|---|---|---|---|
| New players (first action after 2026-11-26) | 2 of 2 eligible | none eligible yet | not measurable (relaunch was 9 days ago) |
| Converted veterans | **5 of 446** came back at all | 3 of 445 | not measurable yet |

**About 1% of veterans have come back.** They kept everything (446 profiles, ₪12.8M converted), but almost none have opened the bot's economy since.

### 1.3 Where new players stop

1 of the 2 new players has been inactive for 2+ days. Their last logged action was a coinflip payout, after 104 actions. **The sample is one player, so there's no pattern to draw.** Measuring this properly needs a command-use counter (Phase 1 adds one; section 6).

### 1.4 Coin supply

| Day | Wallet | Bank | Total | Profiles |
|---|---|---|---|---|
| Nov 27 | ₪12.42M | ₪0.48M | ₪12.90M | 445 |
| Dec 1 | ₪12.44M | ₪0.50M | ₪12.94M | 448 |
| Dec 5 | ₪12.51M | ₪0.51M | ₪13.02M | 451 |

- **Flat**: +0.9% in 9 days. Almost all of it is the migrated balances.
- Median wallet + bank: **₪1,000** (the starting wallet). Most veteran profiles hold ₪1,000 and nothing else.
- The top 1% (5 profiles) hold **19%** of all coins.
- "Active in the last 30 days" counts every profile, because the migration set everyone's last-active date, so it isn't a usable figure.

### 1.5 Sources and sinks, last 30 days (excluding the migration)

| Sources | Coins | Sinks | Coins |
|---|---|---|---|
| Blackjack payouts | ₪236k | Blackjack bets | −₪309k |
| Achievements | ₪126k | Shop | −₪75k |
| Admin `/eco give` | ₪100k | Coinflip bets | −₪65k |
| Weekly + daily | ₪105k | Crash bets | −₪50k |
| Business | ₪58k | Slots bets | −₪34k |
| Slots, coinflip, crash payouts | ₪139k | Tools | −₪11k |
| Gathering (fish, mine, dig, work, beg, search, crime, sell) | ₪11k | Fines, bail | −₪7k |

Gambling is roughly break-even (bets ₪458k, payouts ₪423k). The gathering loop produced almost nothing because almost nobody played it.

### 1.6 What the data means for the design

1. **The first problem is getting players to come back, not depth.** 441 veterans own progress they haven't looked at, so a welcome-back reason and reminders matter more than new systems.
2. Gambling is what the few active players do. The rework should make the gather → craft → collect loop more rewarding than the casino, without nerfing the casino.
3. **We can't measure progress without a usage log.** Phase 1 adds a privacy-safe daily command counter (counts per command per day, no user IDs) and a per-player "first seen / last seen / days active" record, so the next report can answer where players stop.

---

### 1.7 Reach: all of OctBot, not just the economy (2026-12-05)

Counts only. Commands are counted per day in `command_uses` since **2026-12-02** (counts only; correction: the first version of this report missed it). The bot's own logs (and Lavalink's) reset on every deploy.

**Top commands, Dec 2–5 (306 uses):** `/play` 120, `/music` 33, `/blackjack` 27, `/tts` 22, `/join` 14, `/coinflip` 7, `/balance` 6, `/beg` 6, `/mine` 6, `/work` 5, `/fish` 5, `/daily` 4, `/help` 4, `/karaoke` 3, `/hunt` 3. Per day: 54, 69, 141, 42. **Music and TTS are about 60% of all use.**

| | |
|---|---|
| Servers OctBot is in | **91** (85 had it before 2026, from the original bot) |
| Joined since the relaunch (Discord's join dates) | **4** (3 in the last 7 days) |
| Left since the relaunch | unknown: `ERROR_LOG_CHANNEL_ID` isn't set in production, so join/leave notices went nowhere; section 13.1 counts both from now on |
| Servers with members chatting (chat XP), last 7 days | 7 servers, 52 members (passive: it's chat in a server OctBot is in, not use of OctBot) |
| Servers where admins changed settings, last 7 days | 3 |
| Warnings, karaoke, AFK, raid hits, last 7 days | none |
| Music today (00:45–21:20 UTC, Lavalink's log) | 94 songs in **2 servers** (73 searches, 97 links) |
| TTS today | 105 clips in 2 servers (mostly our own testing) |

**Reading:** OctBot sits in 91 servers, but only a handful use it. Of 85 servers inherited from the original bot, almost none are active. Reach and the first experience are the gap.

## 2. The connected loop

Today each activity pays coins on its own. The rework connects them:

```
gather (mine / fish / hunt / dig)  →  materials  →  craft tools and upgrades
        ↑                                              ↓
   rarer areas  ←  skill levels  ←  better tools  →  rarer items
        ↓
 collections (book, sets, shinies) + selling (market or shop)
```

### 2.1 Skills and areas

- **One skill per activity:** Mining, Fishing, Hunting, Digging. Levels 1–50, separate from the account level.
- **Skill XP:** 10 per action, +5 for a rare find, +25 for epic or better. One action roughly every 30–60 s of active play, so about 600–900 skill XP an hour across activities.
- **Curve:** level n needs 50 × n^1.6 XP. Level 10 after about 3 h of that activity, 25 after about 20 h, 50 after about 90 h.
- **Areas:** each skill unlocks 5 areas. Higher areas have rarer drop tables and their own collection page. Each also needs a minimum tool tier, so tools stay the gate as they are today.

| Area tier | Skill | Tool tier | Item value vs. area 1 | Tool wear |
|---|---|---|---|---|
| 1 (today's tables) | 1 | any | 1.0× | 1.0× |
| 2 | 10 | 2 | 1.25× | 1.15× |
| 3 | 20 | 3 | 1.5× | 1.3× |
| 4 | 30 | 4 | 1.8× | 1.45× |
| 5 | 45 | 5 | 2.2× | 1.6× |

Example areas:
- **Mining:** Quarry, Copper Caves, Crystal Grotto, Magma Depths, Void Rift.
- **Fishing:** Pond, River, Reef, Deep Sea, Abyss.
- **Hunting:** Meadow, Forest, Tundra, Jungle, Badlands.
- **Digging:** Beach, Old Town, Desert Ruins, Glacier, Sunken City.

**Income guard:** the area multipliers replace part of today's tool-tier value multiplier, so a late player's hourly gross stays within **±5% of BALANCE.md's per-hour table**. Higher areas mostly change *what* you find (rarer collectibles, materials), not how many coins you make. A test enforces this, like the current "balance targets".

### 2.2 Materials and crafting

- **Materials:** every gather action can drop 1–2 materials besides its item: ore and gems (mining), scales and pearls (fishing), hide and bone (hunting), relic shards and clay (digging). Each has 3 grades (common, fine, flawless) that scale with area. Materials stack in the inventory and can be sold (low price) or traded.
- **Crafting** (`/craft`) replaces buying tools with coins only. A recipe needs coins and materials:
  - Tier 3 pickaxe: ₪20,000 + 40 ore + 10 fine gems. Today it's ₪25,000 in the shop.
  - Tier 5: ₪250,000 + 120 flawless ore + 30 flawless gems + 10 relic shards.
  - The coin part is about 80% of today's price, so crafting is a slight discount that's earned with materials, and cross-activity materials make players use more than one loop.
- **Upgrades:** tools get 1–3 upgrade slots, for example +5% luck, −10% wear, or +1 material per action. Upgrades cost materials plus coins (a sink, ~₪5k–50k each) and can be swapped out. Today's tool repairs stay.
- The old shop prices stay as an option at +25% for players who don't want to craft.

### 2.3 Expected daily earnings per activity

Engaged player, 1.5 h of activities a day, as in BALANCE.md's combined income. Per-activity rows are **gross** coins (BALANCE.md's per-hour table × 1.5); the total row is **net of tool wear**, as in `scripts/income-report.ts`. The "after" column is the target the build has to meet in tests.

| Activity | Lv 5 today | Lv 5 after | Lv 35 today | Lv 35 after |
|---|---|---|---|---|
| Work | ₪7.8k | ₪7.8k | ₪52k | ₪52k |
| Mine | ₪9.0k | ₪8.6k + materials | ₪51k | ₪49k + materials |
| Fish | ₪11.4k | ₪10.9k + materials | ₪39k | ₪37k + materials |
| Hunt | ₪4.5k | ₪4.3k + materials | ₪18k | ₪17k + materials |
| Dig | ₪6.6k | ₪6.3k + materials | ₪22k | ₪21k + materials |
| Garden (new) | — | ₪2.5k | — | ₪9k |
| Pet expeditions (new) | — | ₪1.5k | — | ₪6k |
| **All activities + new loops, net of tool wear** | **₪44.7k** | **₪47.4k (+6%)** | **₪165k** | **₪175k (+6%)** |

The "after" totals: gathering coins (mine, fish, hunt, dig) drop about 4% (−₪1.3k at level 5, −₪5.2k at level 35), and the garden and expeditions are added.

Materials are worth about 5% of the coins they replace, sold or crafted. Their real value is in crafting and collections.

---

## 3. Come-back-later timers

Short check-ins that pay for coming back, capped so that someone online all day doesn't earn more than someone who checks in twice.

| Loop | How it works | Cap | Share of daily income |
|---|---|---|---|
| **Garden** (level 3) | 2 plots (up to 6: ₪10k, 25k, 60k, 150k). Seeds from the shop (sink: ₪200–5,000). Crops grow in 1 / 4 / 8 / 24 h; rarer seeds take longer and are worth more. Ready crops wait 2× their grow time, then wilt to half value (never to zero). Crops sell, feed pets (cheaper than buying food), or go into the "Harvest" collection page. Rare crops (1 in 50) have shiny variants. | 6 plots | ~5% |
| **Pet expeditions** (pet level 3) | Send the pet for 1 / 4 / 8 h at Low / Medium / High risk. It brings back materials, coins and sometimes a collectible. Higher risk: better loot, but a 10 / 25% chance the pet comes back tired (−30% happiness) with half the loot. A pet is never lost. The pet's perk is off while it's away. | 1 expedition at a time | ~3% |
| **Business** (exists) | No change to income. Adds a "Collect all" button and a reminder when it's about to stop earning (8 h). | as today | as today |

**Reminders (opt-in, `/remind`):**
- Players opt in per type: garden ready, expedition back, business full, daily reset, streak at risk.
- At most 3 DMs a day per player, at least 2 h apart, never between 23:00 and 08:00 in the player's chosen time zone (today's `remindHour` setting).
- Every DM has an "Off" button that turns off that reminder type straight away. Reminders stop by themselves after 14 days of inactivity and come back if the player returns.
- No reminder is ever sent to someone who didn't turn it on, including veterans. Same rule as the vote reminder: no nagging.

---

## 4. Streaks and welcome back

- **Daily streak (exists):** multipliers 1× → 2.5× and milestones up to day 100 stay.
  - New: a **streak freeze is earned** automatically every 7 days of streak, at most 2 saved. It's used automatically when a day is missed. Bought freezes (exist) stack up to 5.
  - New milestones: day 150 (₪750k + "Unbroken" title) and day 365 (₪2M + an animated card background). These are long tails that cost little, because few will reach them.
- **Activity streak (new):** do at least 3 different activities a day. At 3 / 7 / 14 / 30 days you get a Common / Rare / Rare / Epic crate. It resets without freezes, to keep it simple.
- **Welcome-back chest:** claimed with `/daily` after 3+ days away.

| Days away | Chest | Extra |
|---|---|---|
| 3–6 | Common Crate + ₪5,000 | — |
| 7–29 | Rare Crate + ₪15,000 | 1 free streak freeze |
| 30+ | Epic Crate + ₪40,000 | "Welcome back" week: +25% XP for 3 days, quests reset |
| Converted veterans, first visit after the rework | Epic Crate + the veteran badge reminder | A short "what's new" card |

At most one chest every 14 days per player, and the anti-alt rules apply (new accounts and profiles can't claim). In coins it's about one day's income at each stage, so it isn't worth leaving on purpose.

---

## 5. Collection book

`/collection` (and a row on `/profile`) with pages:

| Page | Items | From |
|---|---|---|
| Fish | 16 today + 4 per new area (36) | fishing (today's fishdex becomes this page) |
| Gems and ores | 10 + 20 (30) | mining |
| Bugs | 24 (new) | garden (rare), search, digging in grass areas |
| Fossils | 20 (new) | digging (desert, glacier) |
| Treasures | 6 + 18 (24) | digging, crime loot, raid drops |
| Harvest | 16 (new) | garden |
| Event (rotating) | limited | world events (section 8) |

- **Shiny variants:** any collectible has a 1 in 256 chance to be shiny (1 in 200 with a Luck Potion). It's shown with the shiny treatment (section 9.3), sells for 5× and has its own checkbox in the book. Shinies never affect income beyond that 5× sale, which works out to under 2% of activity income.
- **Set bonuses:** each page has 3–5 named sets (e.g. "Reef Dwellers": 6 reef fish). Completing a set gives a one-off reward (₪10k–250k by set size and rarity), a title, and a showcase slot on the profile card.
  - **No permanent coin bonuses:** they'd break the income targets and widen the gap between old and new players.
  - The one exception is +1 luck in that activity for completing a whole page, capped at +3 total.
- **Completion rewards:** the fishdex's 25/50/75/100% rewards stay as they are, and the other pages get the same steps scaled to their size. Players who already claimed fishdex steps keep them and can't claim them twice.

---

## 6. Social

### 6.1 Clans

- Create for ₪250,000 (a sink). Up to 30 members, with an owner, officers and members, and one clan per player.
- Joining is by invite, or by request if the clan is open.
- **Clan bank:**
  - Members deposit coins. Deposits count as transfers and pay the 5% give tax.
  - Only officers can withdraw, at most ₪50k per officer per day, with every move logged in `/clan log`.
  - It can't buy anything directly. It pays for clan upgrades (more slots, a clan banner, the weekly quest reroll), which are sinks.
- **Weekly clan quests:** 3 shared goals, e.g. "catch 500 fish", "dig 50 treasures", "deal 20k raid damage". Completing them adds clan score, and each member who contributed 5+ times gets a Rare Crate (one per player per week, anti-alt).
- **Weekly clan score:** the sum of members' season points plus clan quests. A global top 10 gets cosmetic rewards (badge, banner colour). No coins at the top, to avoid wealthy clans feeding themselves.
- Leaving a clan costs nothing. A member who joins mid-week can't claim that week's rewards (stops clan-hopping).

### 6.2 Server shop (admins)

- Admins (Manage Server) create up to 25 items in `/settings` or on the dashboard: a role (must be below OctBot's role), a title text, or a "server badge" (an emoji they pick).
- Prices run from ₪1,000 to ₪10M. **Coins spent are destroyed**: the admin gets nothing, so servers can't farm coins with it. That makes it a sink.
- Role items can expire after 7 or 30 days or be permanent. New accounts (anti-alt) can't buy role items.
- Every purchase is logged in the server's settings history.

### 6.3 Market (auction house)

- `/market list <item> <price>`, `/market buy`, `/market search`. Listings last 48 h. The listing fee is 1% (paid upfront, kept even if it doesn't sell), and the sale fee is 5% taken from the seller. Both are destroyed.
- **Price bounds:** 0.5× to 5× the item's reference value (its sell price, or the last 7 days' median sale). This stops coins being passed between alts through silly prices.
- Untradable items (vote crates, snowflakes, event keepsakes) can't be listed.
- Limits: 10 listings per player, and the daily giving limit applies to market purchases between the same two players.
- **Trades stay as they are** (direct, with tax). The market is for selling to anyone, asynchronously.

---

## 7. Coin sources and sinks after the rework

Targets, checked in `scripts/income-report.ts` and tests:
- Total daily income per stage stays within **+10%** of today's combined table: ₪49k / ₪78k / ₪136k / ₪258k.
- Non-prestige sinks reach **~15%** of a level-35 player's gross income (PLAN.md §11), up from ~4% today.

| New source | Lv 5 / day | Lv 35 / day |
|---|---|---|
| Garden | ₪2.5k | ₪9k |
| Pet expeditions | ₪1.5k | ₪6k |
| Set and page rewards (one-off, spread over 60 days) | ₪1k | ₪3k |
| Welcome-back chest (only after absences) | ₪0 on active days | ₪0 |
| Activity streak crates | ₪1k | ₪1k |
| **Total new** | **~₪6k (+8%)** | **~₪19k (+7%)** |

Gathering coins drop by about 4% (section 2.3: −₪1.3k at level 5, −₪5.2k at level 35), so total daily income rises about **+6% at level 5** (₪78k → ₪83k) and **+5% at level 35** (₪258k → ₪272k), inside the +10% target.

| New sink | Lv 35 / day | Share of gross (₪272k) |
|---|---|---|
| Crafting (coin part) and tool upgrades | ₪12k | 4.4% |
| Seeds and plots | ₪4k | 1.5% |
| Market fees (5% + 1%) | ₪3k | 1.1% |
| Clan creation and upgrades (spread) | ₪2k | 0.7% |
| Server shop purchases | ₪6k | 2.2% |
| Today's non-prestige sinks | ₪11k | 4.0% |
| **Total non-prestige** | **₪38k** | **~14%** |

The server shop and market figures depend on how players use them. The income report will state its assumptions, as it does today.

---

## 8. Weekly world events

A different event each week (Monday 00:00 UTC to Sunday 23:59). Each has a theme, a **limited collectible set** (only obtainable that week, coming back a year later at the earliest), and a small boost to one activity's *rare find chance*, never its coins.

| Example | Boost | Limited items |
|---|---|---|
| Gold Rush | Mining: rare finds ×1.5 | 4 "Gold Rush" nuggets |
| Fishing Frenzy | Fishing: rare finds ×1.5 | 4 festival fish |
| Bug Bloom | Garden bugs ×2 | 4 glowing bugs |
| Dig Week | Digging: treasure ×1.5 | 4 ancient coins |
| Night Market | Market fees halved | 4 lanterns (crafted from materials) |

- **How it fits with what exists:**
  - Raids and community goals keep their weekly schedule. The event only changes which activity the goal favours.
  - Season points work as now.
  - **During the winter event (Dec 18 → Jan 2) there is no world event,** so the winter event stays as designed.
  - Weekly events start the Monday after Season 1 starts, so Season 1's timing isn't touched.
- Limited items go in the "Event" collection page and can be traded.

---

## 9. Visual identity

### 9.1 Audit: what we use today

| What | How | Notes |
|---|---|---|
| UI icons (menus, buttons, titles) | Tabler outline icons (MIT) rendered to 64×64 PNGs in 3 colours, uploaded as application emoji (`oi_` prefix). 97 icons, 245 images. | Consistent and clean. |
| Badges | 6 fixed-colour badges (founder, veteran, vote, winter…) | Fine. |
| **Items, fish, ores, loot, pets** | **Unicode emoji** (~90 items) | **Inconsistent:** many fish share 🐟, ores and gems are mostly 💎/🪨, and the look changes by platform (Apple vs. Android vs. Windows). |
| Rarity | Coloured circle emoji (⚪🟢🔵🟣🟠🔴) and embed colour | Plain; the item itself doesn't look rarer. |
| Cards | Rank, profile and level-up cards (canvas, Poppins/Noto fonts) | Look good; the only image moments today. |
| Catches, crates, shop, inventory, fishdex | Text and emoji lists | **The plainest spots**, and the ones players see most. A legendary catch looks the same as a common one. |

### 9.2 One art style for items

**Proposal:** game-icons.net silhouettes for items, rendered by our build script onto a **rarity frame**: a rounded square with a gradient by rarity (grey → green → blue → purple → orange → red, matching today's six rarities).
- **Why game-icons.net:** over 4,000 consistent, single-colour icons covering fish, gems, tools, bugs, fossils and treasures, so ~300 items can share one style. They can be tinted, and they fit beside our Tabler outline icons: filled items, outline UI.
- **Licence:** CC BY 3.0, so each author must be credited (mostly Lorc, Delapouite and a few others). The credits go in `/help` → About and the website's Credits page, generated from a list kept next to the icon definitions. *Check the licence on the site before we start.*
- **Kenney (CC0)** packs, no credit needed, as a backup source for anything game-icons doesn't cover (e.g. UI frames, coins).
- **Custom pieces (commission or make once):** the crate set (5 rarities, closed and open), the rarity frames, the shiny overlay and a small OctBot mascot (octopus) for cards. About 15 pieces, used everywhere.
- **AI-generated art:** not recommended for items. The style drifts between pieces, the licence and training-data questions are unsettled, and it can't be regenerated consistently when we add items. It's fine as a reference for briefing the custom pieces.

### 9.3 Shiny treatment

The same icon in a gold foil gradient with a white sparkle in one corner, plus a subtle animated shine on image cards only (static in emoji). It's readable at emoji size: the frame turns gold whatever the rarity, and the rarity colour moves to a thin inner border.

### 9.4 Image cards for big moments

Same renderer as the rank card (`src/lib/cards.ts`, @napi-rs/canvas, Poppins).

| Card | When | Contents |
|---|---|---|
| Rare catch | Epic or better, or any shiny | Item icon (large, framed), name, rarity, weight or size, area, "first ever" ribbon if new to their book |
| Crate opening | Rare crates and up | Crate art, then the items in a row with their frames (one static image; no animation) |
| Level-up | exists | Unchanged; adds skill level-ups |
| Collection complete | Set or page completed | Grid of the set's items, title earned |
| Season results | End of season | Rank, points, rewards, top 3 avatars |
| Collection page | `/collection` | 5×4 grid of framed icons, **dark silhouettes for missing items**, shiny checkmarks, page progress bar |

- **Fast:** cards are cached by a hash of their contents (in memory, ~200 most recent). Item icons are pre-rendered at build time, so a card only composes images.
  - Target: under 80 ms to render on the VM and under 250 KB as PNG.
  - Collection pages change only when the book changes, so they're mostly cached.
- **Readable on phones:** 1000×600 px cards with text at least 28 px, at most 2 lines of text per area, no thin fonts and high-contrast colours. The same `readableAccent` contrast checks the rank card uses.

### 9.5 Application emoji plan

- **Limit:** Discord allows 2,000 application emoji per bot. We use 245.
- **Naming:**
  - `oi_<key>_<variant>_<hash>` stays for UI icons.
  - Items get `it_<itemId>_<hash>`, with a shiny version `it_<itemId>_s_<hash>` only for collectibles.
  - The hash means a changed icon uploads as new and the old one is removed, as `sync.ts` does today.
- **Which items get one:** every item that appears in lists: inventory, shop, catches, collection rows, market, about 300. Shiny versions only for collectibles, about 150.
- **Budget:** 245 + 300 + 150 ≈ **700 of 2,000**. That leaves room for event items (about 20 a week, kept after the event) for over a year.
- **Upload and sync:**
  - Extend `scripts/icons/build.ts`: item definitions get an `icon` (game-icons name or custom file), rendered with their rarity frame into `assets/items/`, plus a manifest of hashes.
  - Extend `scripts/icons/sync.ts` to upload and remove `it_` emoji like `oi_`, then store a key → emoji ID map that `src/lib/icons.ts` reads at startup.
  - A test fails if an item has no icon, so new items can't ship without one.
  - Uploads go to the test bot first, then the real bot with `--force` (as today).

---

## 10. Migration (nothing lost)

| Today | After |
|---|---|
| Wallet, bank, items, crates, cosmetics, titles, badges | Unchanged |
| Tools and tool tiers | Kept; their tier sets which areas they reach |
| Fishdex progress and claimed rewards | Becomes the Fish page of the book; claimed rewards stay claimed |
| Lifetime stats (fish caught, ores mined, …) | Seed the new skill levels: e.g. 1 skill XP per past action, capped at level 25, so veterans start ahead but still have the top half to earn |
| Loot already owned | Counts toward the book (owning it = found it) |
| Daily streak, freezes | Kept; earned freezes start from the current streak |
| Pets, business | Kept; expeditions and "Collect all" are added |
| Account level, prestige | Unchanged |
| Shop tool prices | Still available at +25% as the no-crafting option |

**What changes for current players:**
- Gathering pays about 4% fewer coins and drops materials instead.
- Tools are cheaper if crafted.
- Higher areas need skill levels. Veterans start with levels from their stats, so most already reach area 2–3.

---

## 11. Phases (decided 2026-12-05)

| # | Phase | Notes |
|---|---|---|
| **1** | **Get players in** (section 13) | Usage counter, first-run flow, welcome-back chest, economy hints where people already are |
| **A** | **Item art, in parallel** (section 13.6) | game-icons.net on rarity frames for the existing ~90 items, unique per fish; emoji + cards |
| 2 | Collection book | as section 5; **step 1 built 2026-12-06**: `/collection` (pages Fish, Wildlife, Gems, Treasures; 11 sets; shinies), backfill, book tile on the profile card (BALANCE.md "Collection book") |
| 3 | Garden and pet expeditions | as section 3; **built 2026-12-06 as phase 2 step 4** with the Bugs and Harvest pages, /remind and pet art (BALANCE.md "Garden and pet expeditions"; extras and expedition coins lowered for the 6.5% guard) |
| 4 | Skills and areas | as section 2.1; veteran skill seeding capped at level 25; **built 2026-12-06 as phase 2 step 2** (smaller luck and wear than 2.1's table to keep BALANCE.md's targets; see BALANCE.md "Skills and areas") |
| 5 | Materials and crafting | as section 2.2; **built 2026-12-06 as phase 2 step 3** (shop prices unchanged instead of +25%; gems stay collectibles; upgrade slots later; BALANCE.md "Materials and crafting") |
| 6 | Weekly world events | as section 8, after the winter event |
| 7 | Server shop | as section 6.2 |
| later | **Clans and market** | only once **weekly economy players pass ~50** (8 today), measured with the usage counter |

## 12. Decisions (2026-12-05)

1. Phase 1 is "get players in"; art runs in parallel as its own phase (A).
2. game-icons.net with credits.
3. Clans and the market wait until weekly economy players pass ~50.
4. Veteran skill seeding capped at level 25.

## 13. Phase 1: get players in (approved 2026-12-05; release 1 usage counter and release 2 first run + welcome back built)

### 13.1 Usage counter (privacy-safe)

- **Per command per day:** `usage_daily` documents `{ day, name, count, players, servers }`.
  - `name` is the command and subcommand (`tts say`), a button or menu screen (`ui:shop`), or an event (`music.track`, `tts.clip`, `server.join`, `server.leave`).
  - Distinct players and servers are counted in memory for the day and written as **numbers only**, every 5 minutes (a restart can undercount the distinct numbers for that day; the counts themselves are exact).
  - **No user or server IDs are stored.**
- **Per profile:** `firstSeenAt` and `daysActive`, the number of distinct days with any command. The privacy policy already lists "stats, and when you were last active", so no policy change.
  - Backfilled from the coin log for existing profiles.
  - `lastActiveAt` is fixed for migrated profiles: their migration date stops counting as activity.
- **Servers:** joins and leaves counted per day, plus the existing notice in the error-log channel. The production `ERROR_LOG_CHANNEL_ID` gets checked, since no notices were found.
- **Report:** `/eco stats` (owner only) gets a "Reach" page:
  - servers active 1/7/30 days, players active, top 15 commands (7 and 30 days)
  - music sessions per day, new players, day-1/7/30 return
  - where new players stop (last command before 3+ days away)

  `scripts/reach-report.ts` prints the same.
- Data older than 400 days is deleted.

### 13.2 First run: servers

When OctBot joins a server (once per server ever; `guild_settings.welcomedAt`), it posts **one** message:
- **Where:** in the server's system channel, else the first text channel where it can post with embeds.
- **Who it mentions:** nobody (no pings).
- **Content:**
  - One line on each of: music, TTS, economy and games, levels, moderation.
  - "Start here: `/menu`".
  - The **setup checklist** (the dashboard's checks: mod log, drop channels, TTS channels, level-up messages), shown as ✅ / ⬜.
  - Buttons: **Open dashboard** (link) and **Setup in Discord** (opens `/settings`, Manage Server only).
- Servers that already have OctBot get nothing (no catch-up posts to the existing 91).

### 13.3 First run: players (getting started)

On a player's first economy command (new profiles only; veterans skip it), a 4-step chain appears as a one-line footer under that command's result:

| Step | Do | Reward |
|---|---|---|
| 1 | `/work` | ₪1,000 |
| 2 | `/fish` | ₪1,500 |
| 3 | `/daily` | Common Crate (untradable) |
| 4 | `/shop` and buy anything | ₪2,000 + "Getting started" done |

- **Total:** about ₪9,000, which is enough for the Wooden Pickaxe (₪2,000) and close to the design target's first 10 minutes.
- **Display:** each step shows "Getting started 2/4: now try `/fish`" with a **What next** button that opens that command's screen. After step 4 the player sees "Next: `/quests` and `/menu`".
- **Where it's stored:** `onboarding.step` on the profile, next to today's `crateClaimed`.
- **Anti-alt:** the crate is untradable, and coin rewards are paid once per profile. The existing anti-alt rules already block new accounts from the riskier rewards.
- A **Skip** button ends the chain.

### 13.4 Welcome back

- **Who:** converted veterans on their first command since the relaunch (any command, not only economy), and anyone back after 3+ days away.
- **What they see:** an ephemeral **Welcome back** card with their kept progress:
  - balance (wallet + bank), level
  - veteran badge and tier, number of items
  - the cosmetics from today's one-time veteran welcome (merged into this card)
- **The chest:** a **Claim** button, chest by days away as in section 4:
  - Common + ₪5k at 3–6 days, Rare + ₪15k at 7–29 days, Epic + ₪40k at 30+ days.
  - Veterans' first visit: Epic + ₪40k + a 3-day +25% XP boost.
  - At most once every 14 days, with the anti-alt rules.
- **What's new:** one line pointing at `/menu`.
- **No DMs:** it only appears when the player uses OctBot.

### 13.5 Economy hints where people already are

- After a player's `/play` (or `/tts say`), at most **once per player per day**, the reply gets one extra line, e.g.:
  - "-# 🎣 While you listen: `/fish` pays ₪ and fills your fishdex"
  - "-# Your daily reward is ready: `/daily`"
  - "-# Getting started 2/4: try `/fish`"

  The line is picked from what's useful to that player.
- **Not on the shared music panel**, because it's seen by everyone and can't be limited per player.
- **Off switch:** a server setting "Economy hints" (on by default) in `/settings` → General, and on the dashboard (handoff item). Players can't be shown more than one a day across all servers.
- **Measured:** the usage counter counts hints shown, and whether that player used the hinted command within an hour (as a count only).

### 13.6 Art phase A (parallel): built 2026-12-05

- **Source:** game-icons.net through `@iconify-json/game-icons` 1.2.4 (CC BY 3.0). The package has no per-icon authors, so the credit names game-icons.net, Lorc, Delapouite and contributors, and says the icons were changed (`ART_CREDITS` in `src/content/itemArt.ts`, shown in `/help` → About).
- **Mapping** (`scripts/icons/itemMap.ts`): all 68 items and 22 tools, approved 2026-12-05. Every fish has its own icon; the swordfish and coelacanth are our own simple glyphs (`CUSTOM_BODY` in `scripts/icons/itemArt.ts`). 15 loose matches are marked in the file. Pets are art phase B.
- **Frames** (`scripts/icons/itemArt.ts`): rarity shows in colour and frame style (common plain, uncommon thin border, rare double border, epic corner gems, legendary glow, mythic glow + sparkles); shiny variants get a rainbow edge and sparkles. Tools have no rarity in the game, so they're framed by tier; tiers that share an icon (rods 1–4, pickaxes 1–5, spade 2–3) get 1–5 pips. Emoji sizes use bolder glyphs where needed (the crate).
- **Build:** `npx tsx scripts/icons/build-items.ts` → `assets/items/<id>.emoji.png` (128 px, from the emoji-size artwork), `<id>.card.png` (256 px) and `manifest.json`. A test fails if an item or tool has no art. Contact sheet: `npx tsx scripts/icons/items-sheet.ts <out.png> [--only id,id]`.
- **Emoji:** the bot uploads them itself at startup (`syncItemArt` in `src/lib/itemArt.ts`) as `it_<id>_<hash>`, removes stale `it_` ones, and swaps every copy of each item's emoji (items, fish, animals, treasures, tools, boosts). The first upload takes about 30 s; until then, and if an upload fails, the standard emoji shows.
- **Cards:** the item's 256 px art as the embed picture on the inventory and shop item screens (so opened crates too), `/iteminfo`, rare-and-up fish and hunt catches, and found dig treasure. Screens always replace the message's attachments so a picture never lingers.

### 13.7 Not in Phase 1

- No DMs to anyone who didn't opt in, and no catch-up posts to existing servers.
- No balance changes beyond the small one-off rewards above. They're counted in `scripts/income-report.ts` as one-offs.
- Clans, market, skills, crafting: later phases.
