# OctBot 3.0 — Balance

All numbers live in `src/content/`. The tables below are generated from them:

```
npx tsx scripts/balance-report.ts
```

Re-run it after changing any number and paste the output here, so this file never drifts from the real config.

## Design targets

- **First 10 minutes:** a new player earns enough for the Wooden Pickaxe (₪ 2,000) and has tried every earning command.
- **Daily player (~30 min/day):** reaches a new unlock every few days. That's roughly 500–600 account XP/day: level 5 (Coder, Gold Pickaxe, Carbon Rod, a Rare Crate) around day 2, level 10 (Chef, Diamond Pickaxe, an Epic Crate) around day 7, and level 20 around day 30.
- **Endgame takes weeks of steady play:** level 35 (CEO) in about 60–80 active hours (currently ~65).
- **More loops mean more choice, not more coins.** Total income per stage stays within ~5% of the Phase 2a numbers (₪15k / ₪31k / ₪69k / ₪130k per active hour); hunting, digging and crime split the same pie.
- **No single loop is more than ~35% of income at any stage.** From level 5 on, work, mining and fishing each carry about 16–27%, hunting about 9–11%, digging 11–15%, and crime, beg and search the rest.
  - Mining scales with pickaxe tier.
  - Fishing, hunting and digging scale with their tool tier (luck + value multiplier).
  - Fishing also pays fishdex completion rewards.
  - Work scales with job and rank.
- **Tool wear is 10–15% of income** mid and late game, and gentler early on (~8%) so the first days feel generous.
- **Every coin source has a sink:** tool wear and repairs, boosts and bank notes, cosmetics, shop crates (worth ~90% of their price), scratch cards (15% house edge), bail, the transfer tax and, in later phases, the gambling edge and business upkeep.
- **/dig** gives up to 3 digs with 🔥 hot / 🌡️ warm / ❄️ cold hints: a player who follows them finds the treasure ~78–85% of the time (simulated in tests); starting in the centre is a trap.
- **/crime** pays little on purpose. Its reason to exist is crime-only loot (Stolen Watch → The Mona Octa) and, in Phase 3, crime achievements and titles.
- **The shop rotation** has per-player daily limits (e.g. 1 Legendary Crate per player per day), not shared stock.

These targets are enforced by tests in `tests/game.test.ts` ("balance targets"), so changing a number that breaks them fails the build.

## Current numbers

### Active play, per hour

| Stage | Work | Mine | Fish | Hunt | Dig | Crime | Beg | Search | **Gross / hour** | Tool wear | **Net / hour** |
|---|---|---|---|---|---|---|---|---|---|---|---|
| New player (first hour) | ₪ 2,798 (19%) | ₪ 3,221 (21%) | ₪ 5,200 (34%) | ₪ 0 (0%) | ₪ 0 (0%) | ₪ 0 (0%) | ₪ 1,341 (9%) | ₪ 2,555 (17%) | **₪ 15,115** | −₪ 75 (0%) | **₪ 15,040** |
| Early (level 5, day ~2) | ₪ 5,231 (16%) | ₪ 5,804 (18%) | ₪ 7,589 (23%) | ₪ 3,037 (9%) | ₪ 4,455 (14%) | ₪ 2,302 (7%) | ₪ 1,341 (4%) | ₪ 2,555 (8%) | **₪ 32,314** | −₪ 2,697 (8%) | **₪ 29,618** |
| Mid (level 15, week ~3) | ₪ 15,037 (22%) | ₪ 14,921 (22%) | ₪ 14,725 (22%) | ₪ 7,465 (11%) | ₪ 9,479 (14%) | ₪ 2,302 (3%) | ₪ 1,341 (2%) | ₪ 2,555 (4%) | **₪ 67,825** | −₪ 8,996 (13%) | **₪ 58,829** |
| Late (level 35+) | ₪ 34,913 (27%) | ₪ 33,440 (26%) | ₪ 26,796 (21%) | ₪ 12,400 (10%) | ₪ 14,975 (12%) | ₪ 2,302 (2%) | ₪ 1,341 (1%) | ₪ 2,555 (2%) | **₪ 128,722** | −₪ 19,067 (15%) | **₪ 109,654** |

Assumes every command is used as soon as its cooldown ends, 85% of minigames won (30% perfect), 80% of fish reeled in and 75% of hunts hit. Finds count at their full value (instant bonus + sell price). Crime (unlocked at level 3) is the average of the three crimes. Percentages are each loop's share of gross income. A new player has no weapon or shovel yet, so hunt and dig are zero in the first row.

### Crime (expected coins per attempt)

| Crime | Success | Payout | Fine + jail | Expected |
|---|---|---|---|---|
| Pickpocket | 75% | ₪ 300–₪ 700 | ₪ 300 + 2 min | ₪ 360 |
| Shoplift | 55% | ₪ 800–₪ 1,800 | ₪ 800 + 5 min | ₪ 432 |
| Hack an ATM | 35% | ₪ 3,000–₪ 6,000 | ₪ 2,000 + 10 min | ₪ 359 |

### Shop sinks

| Item | Price | Average value back |
|---|---|---|
| crate_common | ₪ 5,000 | ₪ 4,452 (89%) |
| crate_rare | ₪ 22,500 | ₪ 21,353 (95%) |
| crate_epic | ₪ 90,000 | ₪ 82,184 (91%) |
| crate_legendary | ₪ 400,000 | ₪ 365,700 (91%) |
| scratch_card | ₪ 1,000 | ₪ 853 (85%) |

Consumables (boosts, bank notes, streak freezes), cosmetics, tool upgrades and repairs are pure sinks.

### Daily and weekly

| Streak (days) | Multiplier | Daily coins | Milestone bonus |
|---|---|---|---|
| 1 | 1× | ₪ 7,500 | — |
| 3 | 1.25× | ₪ 9,375 | ₪ 2,500 |
| 7 | 1.5× | ₪ 11,250 | ₪ 10,000 |
| 14 | 1.75× | ₪ 13,125 | ₪ 25,000 |
| 30 | 2× | ₪ 15,000 | ₪ 75,000 |
| 60 | 2.5× | ₪ 18,750 | ₪ 200,000 |
| 100 | 2.5× | ₪ 18,750 | ₪ 500,000 |

Weekly: ₪ 20,000, +10% per consecutive week up to 2× (₪ 40,000).

Fishdex completion: 25% → ₪ 15,000, 50% → ₪ 60,000, 75% → ₪ 200,000, 100% → ₪ 750,000 (one-off).

### Account levels

| Level | Total XP | Active hours |
|---|---|---|
| 1 | 100 | 0.1 h |
| 3 | 420 | 0.5 h |
| 5 | 943 | 1.2 h |
| 10 | 3,459 | 3.6 h |
| 15 | 8,322 | 8.3 h |
| 20 | 16,308 | 16.1 h |
| 35 | 66,750 | 65.1 h |

## Server levels (Phase 3)

Per server, separate from account levels. XP to the next level is `5L² + 50L + 100`. Chat gives 15–25 XP (average 20) for at most one message a minute; voice gives 10 XP a minute with company. Multipliers (0.5–3×, highest wins) and double XP scale these.

| Server level | Total XP | Counted messages (avg 20 XP) | Or voice hours |
|---|---|---|---|
| 1 | 100 | 5 | 0.2 |
| 5 | 1,150 | 58 | 1.9 |
| 10 | 4,675 | 234 | 7.8 |
| 20 | 23,850 | 1,193 | 40 |
| 30 | 67,525 | 3,376 | 113 |
| 50 | 268,375 | 13,419 | 447 |

## Prestige (Phase 3)

Needs account level 35 (about 65 active hours the first time). Resets level, XP, wallet (to ₪1,000) and bank; keeps everything else, and unlocks use the best-ever level. Each prestige: +5% coins for good and 1 token (2 from prestige 5). Re-levelling to 35 takes the same ~65 hours of actions, minus the Scholar perk (+15% XP) and faster coin income from kept late-game tools. Max prestige 10 = +50% coins; 15 tokens in total, perks and prestige cosmetics cost 15.

## Gambling (Phase 4)

Bets ₪100 up to ₪10,000 + ₪5,000 per (best-ever) account level, max ₪250,000. Per game the max bet is also limited so one round never pays more than ₪2,500,000 (high-low and crash cash out automatically at that point instead). Bets are taken when the round starts and paid at the end.

| Game | Rules | House edge |
|---|---|---|
| Coinflip | 50% to win 1.95× | 2.50% (exact) |
| Slots | 3 reels, 7 symbols; three of a kind 4–25×, two cherries 2.2×, any pair 1.5× (46.7% of spins pay) | 4.63% (exact) |
| Blackjack | 6 decks, dealer stands on 17, blackjack 3:2, double on any two, no split | 1.14% (2M-hand basic-strategy simulation) |
| High-low | next card higher/lower, ties win; each step pays fair odds × 0.97 | 3% per guess |
| Roulette | European, single zero; 2× / 3× / 36× | 2.70% (exact) |
| Crash | P(crash ≥ x) = 0.97 / x; ~4% of rounds end at 1.00× | 3.00% (exact) |

## Social (Phase 4)

- **Rob** (level 5, 30m cooldown): target must have played, been active in the last 24h and hold ₪2,500+. Chance 40% ± 1.5% per level difference (15–60%), −15% against a guard dog. Steals 10–25% of their wallet (max ₪50,000), held 30s: the victim can catch the robber (loot back, fine, 15m jail). Failing costs a fine of 10% of your wallet (₪500–10,000, paid to the target), 35% chance of 10m jail. A padlock blocks one robbery. Targets are protected for an hour after any attempt. Coins only move between players.
- **Heist** (level 10, 4h cooldown, crews of 2–6): ₪5,000 stake each; success 48% (2) → 75% (5+); success pays ₪11,000 each, failure loses the stake (40% jail chance each). It's the only social source of new coins: at most about ₪800/hour per player, under 3% of early-game income.
- **Duel** (level 3): both stake the same; the pot minus 5% goes to whoever clicks DRAW! first.
- **Give / trade coins**: 5% tax. Give, gift and trade need level 3, and only work with players who already have a profile.
- **Anti-alt** (give, gift, trade, duel, being robbed, joining a heist): Discord account 30+ days old and OctBot profile 3+ days old (`antiAlt` in content/social.ts).
- **Daily giving limit** (give, gift and your side of trades, per UTC day): coins 10,000 × account level (max ₪500,000), items 20 (`dailyGiveLimit`).
- **Interrupted rounds**: blackjack, high-low, crash (and the quick games), duels and heists are recorded while open; a restart refunds the stakes at startup and tells the player by DM, or in the channel if DMs are closed.

## Quests (Phase 5a)

3 daily quests (reset 00:00 UTC) and 3 weekly (Monday 00:00 UTC), picked from what the player can do. One reroll per set.

| Reward | Formula | Level 5 | Level 15 | Level 35 |
|---|---|---|---|---|
| Daily quest | ₪250 + ₪75 × level, 40 XP | ₪625 | ₪1,375 | ₪2,875 |
| All 3 daily | Common Crate (every level) | | | |
| Weekly quest | ₪1,500 + ₪350 × level, 250 XP | ₪3,250 | ₪6,750 | ₪13,750 |
| All 3 weekly | Rare Crate (Epic from level 35) | | | |

Per day (dailies + a seventh of the weeklies), at 1.5 active hours a day, with bonus crates counted at their **opened** value: **14.1% mid, 15.7% late**, but 28.1% for a brand-new player and 19.4% early (level 5), because their income is small next to even a Common crate. Coins are 4–7% of income; the bonus crates are the rest. This is **deliberate**: generous early quests help new players get started, and the share settles to ~15% by mid-game (decided 2026-11-24). Test: 12–20% from level 15; under 30% before that. Quests only count real activity: "sell" quests are fish only (shop items sell back below cost), chat messages count once a minute across all servers, and daily/weekly claims don't count as "earned".

## Leaderboards (Phase 5a)

Values are stored on each profile (`board.*`), recomputed inside MongoDB after every change and indexed, so a board is a top-N query, not a scan. Net worth (wallet + bank + item value), server level, account level (prestige first), fish caught, gambling winnings (net, only players ahead), daily streak, fishdex, achievements. This server (members) or global, 10 per page, cached for a minute.

## Events, pets and business (Phase 5b)

- **Chat drops** (admins pick channels, 1–6 an hour): only while 3+ different people chatted there in the last 10 minutes; ₪300–1,500 or (10%) a Common Crate; first grab wins; 10 grabs per player per day (at most ~₪9,000/day); new profiles and accounts blocked by the anti-alt rules.
- **Boss raids** (weekly per server, Monday–Tuesday UTC): HP 6,000 per player active there in the last week (min 3). One attack per 30 minutes: (100 + 25 × level) × 0.8–1.2, ×1.25 with a weapon. Defeated: everyone who hit gets ₪3,000 + their share of ₪30,000 by damage, a Common Crate (Rare for the top 3, Epic for the MVP). **One raid reward per player per week** across all servers, and new profiles/accounts (anti-alt) can't attack or be paid. +3 season points per attack.
- **Community goals** (weekly per server): e.g. "Catch 30 fish per active player"; everyone with 5+ contributions gets ₪8,000 and a Rare Crate when it's reached (**one goal reward per player per week** across servers; anti-alt applies). Only activities that pay out count.
- **Pets** (level 5, ₪40,000–60,000): happiness −2%/hour; feed (₪500, every 4h, +30%) and play (free, every 2h, +15%); perk only at 50%+ happiness, growing to its max at pet level 10: dog −10% rob chance against you, cat +1 luck, parrot +5% coins, octopus +10% XP.
- **Business** (one per player): Lemonade Stand (level 5, ₪15k) → Food Truck (12, ₪75k) → Café (20, ₪250k) → Factory (30, ₪750k); ₪29 / 58 / 85 / 117 per worker per hour (cut 35% on 2026-11-25), 10 workers each; hiring costs 8% of the tier price × 1.15^workers; 10% upkeep; income stops after 8h uncollected (24h with a manager, who also collects every 6h; manager costs half the tier price). Upgrading keeps your workers but charges the difference in their hire cost at the new tier. Hiring a manager pays out what's pending under the old 8h cap first. Managers stop auto-collecting for players inactive 14+ days. Collect events average out to ~1×. Fully staffed and collected round the clock: about 12–17% of a player's income at that stage (test: under 26%). Fully staffed totals: ₪39k stand → ₪212k truck → ₪746k café → ₪2.31M factory; each upgrade pays for itself in 6 / 14 / 29 / 62 days (collected round the clock).
- **Seasons** (30 days; Season 1 starts on `SEASON_1_START`): points from activities (+1), daily quests (+5), weekly quests (+20) and raid attacks (+3). At the end (50+ points to place): #1 ₪250,000 + Legendary Crate + Season Champion badge; #2–3 ₪100,000 + Epic; #4–10 ₪50,000 + Epic + Top 10 badge; #11–100 ₪10,000 + Rare + Top 100 badge. Wallets don't reset.

## Combined daily income (all sources, after Phase 5)

An engaged player's day: 1.5 active hours of activities, all quests, 3 drops, one raid reward and one goal reward a week (5-player raids), a fully staffed business for their stage collected twice a day (factory with a manager at level 35), a parrot at pet level 1 / 5 / 10 (minus feeding), and a top-100 season finish spread over the season. Crates at their opened value. From `npx tsx scripts/income-report.ts` (calculation in `src/game/income.ts`). ⚠️ = more than 20% above the 2a baseline (pre-Phase-5 activity income for 1.5 h).

| Source (per day) | Lv 0 | Lv 5 | Lv 15 | Lv 35 |
|---|---|---|---|---|
| activities | ₪22,560 (46%) | ₪44,427 (54%) | ₪88,244 (61%) | ₪164,482 (60%) |
| quests | ₪8,895 (18%) | ₪10,770 (13%) | ₪14,520 (10%) | ₪30,710 (11%) |
| drops | ₪3,766 (8%) | ₪3,766 (5%) | ₪3,766 (3%) | ₪3,766 (1%) |
| raid | ₪5,108 (10%) | ₪5,108 (6%) | ₪5,108 (4%) | ₪5,108 (2%) |
| goal | ₪4,193 (9%) | ₪4,193 (5%) | ₪4,193 (3%) | ₪4,193 (2%) |
| business | ₪0 (0%) | ₪4,176 (5%) | ₪8,352 (6%) | ₪25,272 (9%) |
| pet | ₪0 (0%) | ₪-778 (-1%) | ₪1,206 (1%) | ₪7,224 (3%) |
| season | ₪1,045 (2%) | ₪1,045 (1%) | ₪1,045 (1%) | ₪1,045 (0%) |
| vote | ₪3,489 (7%) | ₪5,289 (6%) | ₪8,889 (6%) | ₪16,089 (6%) |
| **Total** | **₪49,057** | **₪81,764** | **₪144,693** | **₪272,310** |
| 2a baseline (1.5 h) | ₪22,950 | ₪46,950 | ₪103,350 | ₪194,850 |
| vs 2a (without votes) | +99% ⚠️ | +63% ⚠️ | +31% ⚠️ | +31% ⚠️ |
| vote streak crates, first month only | ₪3,451 | ₪3,451 | ₪3,451 | ₪3,451 |

| Sink at level 35 (per day) | ₪/day | Share of gross income | Assumption |
|---|---|---|---|
| Tool wear and repairs | ₪26,982 | 10% | already taken out of activity income above |
| Business upkeep (10%) | ₪2,808 | 1% | already taken out of business income above |
| Pet food | ₪1,000 | 0% | two feeds a day |
| Give / trade tax (5%) | ₪1,000 | 0% | assumes ₪20k sent a day |
| Duel tax (5% of the pot) | ₪1,000 | 0% | assumes one ₪10k duel a day |
| Casino house edge | ₪727 | 0% | assumes 10% of income wagered at ~3% edge |
| Cosmetics | ₪7,143 | 3% | one ₪100k cosmetic every two weeks |
| Prestige wipe | ₪60,570 | 22% | wallet, bank and loot reset; assumes 25% of earnings still held at prestige |
| **Total** | **₪101,230** | **37%** | gross = ₪272,071 |

**Decisions (2026-11-25):** early game (levels 0–5) is high **on purpose**: raid and goal rewards stay flat so new players join events on equal terms. Business income per worker was cut 35% (₪45/90/130/180 → ₪29/58/85/117) so the late game lands at +23–24%. A test keeps levels 15 and 35 under +25%. The drop cap stays at 10.

**Sinks:** tool wear (already netted out of activity income) and the prestige wipe are the big ones at level 35; together with the smaller ones they remove about a third of gross income, under the assumptions shown.

## Votes (top.gg)

A thank-you for voting, never a requirement (top.gg's rules: votes only add bonuses). Code: `content/votes.ts`, `game/votes.ts`, `services/votes.ts`; setup in `docs/TOPGG.md`.

- **Every vote (every 12h):** a **Vote Crate**, two on top.gg's weekend (Friday–Sunday). Untradable, can't be gifted or sold. 2 rolls: coins (₪350–650 × (1 + 0.15 × level)) 80%, scratch card 12%, rubber ducks 6%, streak freeze 2%. Opened value: ₪1,163 (Lv 0), ₪1,763 (Lv 5), ₪2,963 (Lv 15), ₪5,363 (Lv 35).
- **Vote streak** (days in a row, UTC; streak freezes cover missed days like the daily streak): Rare Crate at 7 days, **Loyal Voter** title at 14, Epic Crate + **Ballot Blue** card background at 30. Once per streak.
- **Monthly badge:** vote on 20+ days in a calendar month (UTC) for "Voter · <month>"; never available again.
- **Server vote party:** a vote counts for every server the voter was active in this week; at max(10, 3 × active players) votes, everyone active there (anti-alt rules) gets a Vote Crate, once per player per week across servers.
- **Per day** for someone voting every 12 hours: 2 × (4 + 3 × 2) / 7 + 1/7 party ≈ **3 Vote Crates**: **6–7% of daily income** at every stage (test: 5–10%). The streak crates add ₪3,451/day in the first month only. Votes are left out of the "vs 2a" comparison (an optional bonus, not play income).

## Winter event 2026 (Dec 18 → Jan 2)

Limited and automatic (`content/winter.ts`; on and off by date). Snowflakes are their own currency: untradable, no coin value, a keepsake after the event.

- **Snowflakes per day** for an engaged player:
  - +3 with `/daily`;
  - snowflake drops: 2–4 each, at most 15 grabs a day, in servers with drop channels (realistically ~5 grabs ≈ 15);
  - the Frost Giant: 10, or 25 for the top 3, in the two event raid weeks (Dec 21 and Dec 28).

  About **18 a day**, so ~290 over the event. A player who only claims `/daily` gets ~65: enough for the title or three Gift Crates.
- **Shop:** Gift Crate 20, "Snowbound" title 60, "Winter 2026" badge 100, "Winter 2026" card background 150. All four cosmetic-side items cost 330 snowflakes; a very active player can get everything.
- **Gift Crate:** untradable, 2 rolls. Coins ₪2,000–5,000 (60%), 3–8 snowflakes (22%), Coin Boost (10%), Luck Potion (8%). Opened value: **₪6,568** (Common Crate ₪4,452). Raid hitters get one per event raid week.
- **Coins created:** the Gift Crates are the only coin source.
  - A player who spends every snowflake on Gift Crates gets ~1 a day: ₪6.6k/day, about 13% of a level-0 day and 3% at level 35, for two weeks.
  - Most players will buy cosmetics instead, so the real figure is lower.
  - Nothing continues after Jan 2, and the event isn't in the income report (it isn't recurring).

## Migration ceiling (Phase 7)

The v2 migration caps corrupt balances at a ceiling derived from the late-game row above. The plan is roughly 30 days of heavy late-game play: late-game ₪/hour × 4 hours × 30 days. With the current numbers that's **≈ ₪ 15.4M**. The exact figure is recomputed from this table when the migration runs.

## Getting started and welcome back (Phase 1, 2026-12-05)

One-offs, not in the daily income table (docs/ECONOMY-REWORK.md 13.3–13.4):
- **Getting started** (new players, once): `/work` ₪1,000 → `/fish` ₪1,500 → `/daily` a Common Crate → a shop purchase ₪2,000. About ₪9,000 with the crate (Common Crate ≈ ₪4,452 opened).
- **Welcome-back chests** (after 3+ days away, at most one every 14 days): 3–6 days ₪5,000 + Common Crate; 7–29 days ₪15,000 + Rare Crate + Streak Freeze; 30+ days ₪40,000 + Epic Crate. Converted veterans' first visit: ₪40,000 + Epic Crate + 3 days of +25% XP. About one day's income at each stage, so leaving on purpose doesn't pay.
- Starter rewards and non-veteran chests are **locked from /give, /gift, /trade and duel bets** for 7 days or until 3 active days (`services/antiAlt.ts`); they can be spent at once. No chest for profiles or accounts the anti-alt rules block.

## Collection book (phase 2 step 1, 2026-12-06)

One-off rewards, not in the daily income table (docs/ECONOMY-REWORK.md 5; content/collection.ts). Only items a player got themselves count (not /give, gifts, trades or admin gives).
- **Pages:** Fish 16 · Wildlife 13 · Gems 5 · Treasures 14 = 48 items. Bugs, Fossils and Harvest are defined but hidden until they have items.
- **Page steps (25/50/75/100%):** Fish = the fishdex rewards (₪15k / 60k / 200k / 750k; claimed ones stay claimed). Wildlife ₪12k / 49k / 163k / 609k; Gems ₪5k / 19k / 63k / 234k; Treasures ₪13k / 53k / 175k / 656k (the fish steps scaled by page size). New coins for completing every page: ≈ ₪2.05M.
- **Sets:** 11 sets, ₪15k–250k each plus a title; ₪960k in total.
- **Whole page complete:** +1 luck in that page's activity (fish, hunt, dig), at most +3. The only lasting effect.
- **Shinies:** 1 in 256 catches/finds of book items (1 in 200 with a Luck Potion); sell for 5×, so about +1.6% on the sale value of those items.
- **Backfill (2026-12-06 dry run):** 14 of 451 profiles get finds from the fishdex, inventories and logged finds; nobody has a reward due yet (₪0). Rewards that become due pay out once, when the player next plays.

## Skills and areas (phase 2 step 2, 2026-12-06)

docs/ECONOMY-REWORK.md 2.1; content/skills.ts. The per-hour and daily tables above include areas: each stage uses the area its players typically reach (level 5: area 2, level 15: area 3, level 35: area 5).
- **Skills:** Fishing, Mining, Hunting, Digging, levels 1–50. Total XP for level n = 25 × (n − 1)². XP per action: fish 30, hunt 40, mine 50, dig 50 (≈600 per active hour each); +50% for a rare find, +150% for epic or better, a third for a miss. Level 10 ≈ 3.4 h of that activity, 25 ≈ 24 h, 45 (area 5) ≈ 80 h, 50 ≈ 100 h.
- **Starting levels:** past actions × today's XP per action, capped at level 25 (2026-12-06 dry run: 4 of 451 profiles get one; two reach the cap in Mining).
- **Areas** (5 per skill; skill level 1 / 10 / 20 / 30 / 45 and tool tier 1–5): rarity luck +0 / +0.25 / +0.5 / +0.6 / +0.75, shiny 1/256 / 1/224 / 1/192 / 1/160 / 1/128, tool wear ×1.00 / 1.03 / 1.04 / 1.05 / 1.05 (lowered again with materials, 2026-12-06, and area 5 from 1.06 with adventures, to keep wear ≤ 15%). **No coin multiplier.** The doc's ×1.15–1.6 wear and +0.5–2 luck broke two targets (wear 10–15% of income; late game under +25% vs 2a), so both are smaller.
- **Effect** (`tests/skills.test.ts` "income guard"): gross per hour +0.8% (level 5), +1.4% (15), +2.0% (35); net per hour +0.7% / +0.9% / +0.7%; daily totals +0.4% / +0.6% / +0.4%. Well within the +10% limit.
- **New finds:** 86 (fish 20, animals 16, gems 20, dig finds 30: 10 treasures and 20 fossils), each sold at its rarity's normal price. Pages: Fish 36, Wildlife 29, Gems 25, Treasures 24, Fossils 20 (134 items).
- **New one-off book rewards:** 16 area sets, ₪25k / 60k / 120k / 250k for areas 2–5 plus a title (₪1.82M in total); Fossils page steps ₪19k / 75k / 250k / 938k.

## Materials and crafting (phase 2 step 3, 2026-12-06)

docs/ECONOMY-REWORK.md 2.2; content/materials.ts, content/crafting.ts. The tables above include both.
- **Gathering coin payouts −4%** (`GATHER_PAY` 0.96 on mine haul and on fish, hunt and dig values; 0.94 since adventures) to make room for materials, as the doc planned.
- **Materials:** 8 kinds (Ore, Crystal · Scales, Shells · Hide, Bone · Clay, Wood), 3 grades (common ₪5, fine ₪20, flawless ₪80). 1–2 per successful action (1.3 on average). Grade by area: 100/0/0 · 85/15/0 · 60/35/5 · 40/45/15 · 25/45/30 %. Sell value per action ≈ ₪6.5 / 9 / 18 / 30 / 45 by area: under 2% of gross (test).
- **Net effect:** daily income **₪49,057** / **₪77,996** / **₪135,324** / **₪257,889** at levels 0 / 5 / 15 / 35: 0.4–1.0% below the skills-and-areas numbers. Late game is back to +22–24% vs 2a.
- **Crafting (a coin sink):**
  - **Tools:** 80% of the shop price plus materials (next tier only). It saves about 20% per tool, once.
  - **Consumables:** about 70% of the shop price plus materials (Padlock, XP Boost, Luck Potion, Streak Freeze, Coin Boost). They resell at 40% of the shop price, below the craft cost.
  - **Craft-only cosmetics:** Forgefire theme ₪50k, Abyssal background ₪80k, Crystal Ring frame ₪80k, Master Crafter title ₪100k, plus fine or flawless materials.
- Shop prices are unchanged. Tool upgrade slots come later.

## Garden and pet expeditions (phase 2 step 4, 2026-12-06)

docs/ECONOMY-REWORK.md 3; content/garden.ts, content/pets.ts (expeditionRules), content/bugs.ts. Included in the daily table above (rows `garden` and `expedition`).
- **Income guard:** the late-game cap vs 2a was raised from +25% to **+32%**, as the doc's 2.3 table planned. A new test keeps garden + expeditions **≤ 6.5% of daily income** at every stage. Now: 4.5% (level 5), 6.3% (15), 5.2% (35); +31.1% / +31.4% vs 2a at levels 15 / 35.
- **Model:** two check-ins a day. 8 h crops in every plot (2 / 4 / 6 plots at levels 5 / 15 / 35); two 8 h Normal expeditions (pet level 1 / 5 / 10; expeditions need pet level 3).
- **Garden** (account level 3): 2 plots, then ₪10k / 25k / 60k / 150k.
  - **Crops:** 16, 4 each at 1 / 4 / 8 / 24 h. Seed ₪200 / 800 / 2,000 / 5,000 → crop ₪290 / 1,150 / 2,700 / 7,000, so every grow time pays about ₪85–90 per plot-hour.
  - **Watering:** once, cutting the time left by 20%.
  - **Wilting:** a ready crop waits 2× its grow time, then wilts. A wilted crop pays half its value in coins, never zero, and still counts for the book.
  - **Harvest:** 1 crop + 1 common material + a bug 5% of the time. Shiny 1 in 50 on 8 h and 24 h crops.
  - **Tuned for the guard:** the planned 25% second crop and 20% seed back are off.
  - **Seed drops:** a common or uncommon seed on 4% of /search and /dig.
  - **Pet food:** a crop can feed the pet instead of ₪500.
- **Expeditions** (pet level 3; one at a time; perk off while away): 1 / 4 / 8 h at Safe / Normal / Risky.
  - **Coins:** ₪13 × pet level × hours × 1 / 1.3 / 1.7 (₪40 in the plan; lowered to ₪15 for the guard, then ₪13 to make room for the tide pool).
  - **Failure:** Normal 10%, Risky 25% → half the loot and −30 happiness. The pet is never lost.
  - **Other loot:** 2 + 1 per 2 h materials (Safe common; Normal 30% fine; Risky 40% fine, 15% flawless); a collectible (treasure or bug, rare or below) 2 / 5 / 10%; pet XP 5 per hour.
- **Bugs:** 24, found on harvests (5%), /search (3%) and /dig (3%); sold like treasure of the same rarity.
- **New one-off book rewards:**
  - Harvest page steps ₪15k / 60k / 200k / 750k.
  - Bugs page steps ₪23k / 90k / 300k / 1.125M.
  - 4 garden sets (₪20k / 40k / 80k / 150k) and 2 bug sets (₪20k, ₪120k), each with a title.
- **Reminders** (/remind, opt-in per type): at most 3 DMs a day across all types (daily and weekly included), 2 h apart, none 23:00–08:00 in the player's time zone (needed for garden and pet reminders). They pause after 14 days away, and every DM has an Off button.

## Garden card, hybrids, giants and the tide pool (2026-12-06)

Included in the daily table above (the `garden` row). Garden + expeditions: 4.6% (level 5), 6.5% (15), 5.3% (35) of daily income; +31.4% / +31.5% vs 2a at levels 15 / 35.
- **Hybrids:** 8 pairs (neighbours on the 3-wide grid). A ready crop next to its partner becomes the hybrid 5% of the time, instead of the crop. Hybrids sell for the lower partner's price, so they add nothing to income. They're secret in the book until found; set *Crossbreeds* ₪100k + title.
- **Giants:** 1 in 200 garden crops (rolled at planting), 3–10× normal weight, pay 2× the crop. The best one is the "Biggest giant" board (its size multiple). About +0.1% of daily income.
- **Tide pool** (Fishing 10, 2 beds; modelled from level 15 with Coral harvested twice a day): Kelp 2 h ₪100→140, Sea Grapes 6 h ₪300→390, Coral 12 h ₪600→680, Pearl Oyster 24 h ₪1,200→1,500. Each harvest also gives 1 common + 1 fine Shells/Scales; the Pearl Oyster also gives a Flawless one and can be shiny. Set *Tide Pool* ₪60k + title. Tuned to keep the guard (planned: 2 fine materials, flawless from 12 h).

## Townsfolk (RPG Phase 1, 2026-12-06)

- **No coins.** Each townsperson's step pays skill XP (Marlo, Old Grit, Wren: 150/300/450/600/800 over the 5 steps, 2,300 in all, about 4 hours of that activity) and 50 adventurer XP; Sable pays 100/150/200/300/500 adventurer XP. One-time per player, so daily income and the late-game guards don't move; the area gates (skill level and tool tier) still apply.
- The prologue (Oct) keeps getting started's rewards exactly (₪1,000 · ₪1,500 · Common Crate · ₪2,000) and adds only the *Islander* title.
- Each chain teaches one craft-only cosmetic: ₪60,000 + materials each (Tidewater, Lantern-lit, Feathered, Velvet). Coin sinks, like the four crafted cosmetics above.

## Adventures (2026-12-06)

docs/ADVENTURES.md; content/adventures.ts, game/adventure.ts. Included in the daily table above (row `adventures`, from `npx tsx scripts/income-report.ts`).
- **Runs:** 3–5 scenes (areas 1–2: 3, 3–4: 4, 5: 5), about two minutes. **30-minute cooldown** of its own (`adventure`), adventurer level 3 and the region's tool (one wear a run).
- **Per scene:** Safe = 1–2 region materials + ₪20 / 40 / 60 / 90 / 130 (areas 1–5). Risky = **30%** a find from the area's table (+0.25 rarity luck), else nothing. The guide's trick, **once a run**: a sure find + 1 material. Caves finds are a gem 25% of the time, otherwise an ore pocket (two rolls of materials). Skill XP: half the activity's per action, with its rare/epic bonuses. +10 adventurer XP for finishing.
- **Expected run value** (Risky half the time, the trick when offered): areas 1 / 2 / 3 / 5 about ₪400 / ₪430 / ₪620 / ₪1,010 averaged over the regions: about one action of the activity (0.5–1.7×; from level 15, 0.5–1×). Two runs an hour can't beat an hour of the activity (test).
- **The ≤2% rule:** at 3 runs a day (from level 3) adventures are **₪1,284 (1.6%)**, **₪1,864 (1.3%)** and **₪3,020 (1.1%)** of daily income at levels 5 / 15 / 35 (test: ≤ 2% at every stage).
- **Paid for out of gathering:** `GATHER_PAY` **0.96 → 0.94** (fish, mine, hunt and dig coins −2%; content/materials.ts). The late-game guard: **+31.8%** (level 15) and **+31.8%** (level 35) vs 2a, under the +32% cap.
- **Tool wear:** with gross income 2% lower, late-game wear touched 15.02%; area 5 wear went 1.06 → 1.05 (now 14.9%).
- **Cameos** (10% of runs) and **lore pages** (5%) are rare and left out of the model; cameo gifts are common-to-rare finds or crime loot, lore pages give no coins.
