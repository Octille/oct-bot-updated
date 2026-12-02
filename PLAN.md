# OctBot 3.0 — Plan

Status: **approved** — building on the `v3` branch. Phases 1, 2a and 2b done.

## 0. What I found in the current code

The brief's list of problems is accurate, with these corrections and additions:

| Finding | Detail |
|---|---|
| Manager is worse than "does nothing" | Nothing auto-collects, and `!collect` refuses to run when you own a Manager, so Manager owners can **never** receive wages (1 live user affected). |
| `!daily` survives restarts | It is guarded by the persisted `lastDaily`. `mine`, `fish`, `heist`, `rob`, `beg` and `coinflip` do reset on restart (in-memory cooldowns). |
| Two `awardXP` functions | `functions/xp.js` takes `(message, source)` and `functions/economy.js` takes `(message, profileModel, source)`. `beg` and `balance` use one, everything else the other. Level-up perk text differs between them. |
| Race conditions | Confirmed in deposit (`all`), withdraw, transfer, rob (two separate `$inc`s), buy, coinflip, company buy. |
| Coinflip | Confirmed: says "won 2×", pays 1×. |

**Live data (read-only check of your Atlas DB):**

| Collection | Docs | Notes |
|---|---|---|
| `profilemodels` | 77,801 | Mostly v12-era docs: `coins`, `bank`, `Items`, `Company`, old `commands_cooldowns`. Max account level 3, nobody has prestiged, 18 have workers. |
| `guilds` | 317 | prefix, welcomeID, InviteLinks (+ newer autorole/ticket fields) |
| `autoroles`, `reactionroles`, `ticketdatas` | 8 / 50 / 7 | **Old v12 collections still in use by servers.** |
| `afks` | 0 | |

**Some balances are corrupt:** largest wallet ≈ ₪1.49 × 10⁵⁷ and largest bank ≈ ₪5 × 10³¹ (old exploits). These exceed what a JS number can represent exactly and would break leaderboards, net worth and the inflation stats. The migration has to clamp them (see open questions).

## 1. Architecture

```
Discord ──► events/ ──► router ──► commands/ (slash)  ──┐
                          │                             │
                          └──► components/ (buttons,    ├──► services/ ──► models/ (Mongoose)
                               selects, modals by       │      economy, inventory, xp,
                               customId prefix)         │      cooldowns, quests, ...
scheduler (node-cron) ──────────────────────────────────┘
content/*.ts  ◄── every number, item, loot table, job, quest, achievement
lib/          ◄── embeds, formatting, amount parser, canvas, RNG, component helpers
```

Rules that every part follows:

- **Commands are thin.** They parse input, call services and render. No `$inc` anywhere outside `services/`.
- **One economy service** owns every balance and item change. Each change is a single conditional update:
  - debit: `{ _id, wallet: { $gte: amt } }` → `$inc: { wallet: -amt }`
  - two-party moves (transfer, rob, trade, duel, heist split) run in a **Mongo transaction**
  - every change writes a row to `transactions`
  - the negative-balance "stroke" handler is deleted; balances can't go negative any more.
- **Persistent cooldowns:** stored on the user doc as `cooldowns.<key>: Date` and claimed atomically. The claim is `findOneAndUpdate` with `cooldowns.key < now`, so a double-click or a restart can't double-claim.
- **Interaction framework:** a `defineCommand` / `defineComponent` wrapper does the following for every handler:
  - auto-creates the profile silently
  - `deferReply`s when the handler is marked `defer`
  - checks the component's owner id, which is encoded in the `customId`, and answers others with an ephemeral "this isn't yours"
  - catches errors and replies ephemerally, logging to `ERROR_LOG_CHANNEL_ID`
  - applies jail and permission guards
- **Collectors** always disable their components on end; shared via `lib/components.ts`.
- **RNG** goes through `lib/rng.ts`, which can be seeded in tests, so loot, odds and blackjack are testable.
- **Amount parser** (`lib/amount.ts`): `all`, `half`, `1k`, `2.5m`, `10%`, validated server-side against the real balance inside the atomic update.
- **Transactions need a replica set:** Atlas already is one. `docker-compose` Mongo will run as a single-node replica set, and tests use `mongodb-memory-server` in replset mode.

## 2. Folder layout

```
bot/
  src/
    index.ts                 client, intents, login, Mongo connect (fail fast)
    deploy-commands.ts       --guild <id> (dev, instant) | --global (prod)
    config/env.ts            zod-validated env
    content/                 items, rarities, jobs, minigames, ores, fish, hunt, dig,
                             crates, pets, quests, achievements, shop, gambling, business,
                             bosses, levels, prestige, balance (all tunable numbers)
    models/                  User, MemberLevel, Guild, Transaction, ShopRotation, Raid,
                             CommunityGoal, Season, SeasonScore, Warning, RolePanel,
                             Afk
    services/                economy, inventory, cooldowns, accountXp, chatXp, achievements,
                             quests, crates, pets, business, gambling, shop, raids, drops,
                             seasons, leaderboard, modlog
    commands/
      economy/  work, mine, fish, hunt, dig, beg, search, crime, balance, bank (deposit/withdraw),
                daily, weekly, streak, inventory, use, sell, iteminfo, shop, buy, crate,
                business, give, gift, trade, cosmetics, fishdex
      gambling/ blackjack, slots, coinflip, highlow, roulette, crash
      social/   rob, heist, duel, pet
      levels/   rank, profile, levels (admin), achievements, prestige, leaderboard, season
      events/   attack (raid), goal, quests, remind
      music/    play, queue, nowplaying, skip, stop, pause, resume, volume, loop, shuffle,
                seek, jump, restart, join, leave
      mod/      ban, kick, timeout, purge, warn, warnings, settings
      utility/  help, ping, avatar, serverinfo, userinfo, afk, poll, rolepanel
      owner/    eco
    components/              button/select/modal handlers keyed by customId prefix
    events/                  ready, interactionCreate, messageCreate (chat XP, drops, AFK,
                             automod), voiceStateUpdate (voice XP), guildMemberAdd
    scheduler/               jobs: business payouts, manager auto-collect, daily/weekly
                             reset, shop rotation, drops tick, raid spawn/expiry, season end,
                             DM reminders, boost expiry
    lib/                     embeds (palette per category), format, amount, rng, canvas
                             (rank/profile/welcome/level-up cards), components, paginate,
                             minigames
    music/                   lavalink manager + player panel
  scripts/migrate-v2-to-v3.ts
  tests/                     vitest: economy service (in-memory replset), payout math, XP
                             curves, loot rolls, blackjack, quest progress, amount parser,
                             migration mapping
  lavalink/application.yml   (kept)
  Dockerfile, docker-compose.yml, .env.example, README.md, BALANCE.md
```

The old v2 code (`commands/`, `events/`, `handlers/`, `functions/`, `models/`, `index.js`, `utils.js`, `config.json`) and `ascii-table` / `ms` were removed before the Phase 7 cutover. The migration reads the v2 *collections* directly, not v2 code.

## 3. Data models

**User** (global, `_id` = Discord user id)

```
wallet, bank, bankCap                (base from level + bank notes)
account: { xp, level, prestige }     (0–10)
streak: { count, lastDaily, lastWeekly, best }
jailUntil, lastActiveAt, createdAt
cooldowns: { [key]: Date }
inventory: { [itemId]: qty }         (atomic $inc with $gte guards)
tools: { pickaxe|rod|shovel|rifle: { itemId, durability } }
job: { id, shifts, rank }
businesses: [{ id, level, workers, manager, upkeepDue, pending, lastTick }]
pet: { species, name, level, xp, happiness, lastFed, lastPlayed } | null
boosts: [{ kind: xp|coin|luck, mult, expiresAt }]
padlocks, guardDog                   (derived from items/pet; not stored twice)
quests: { daily: {day, list[{id, target, progress, claimed}], rerolled, bonusClaimed},
          weekly: {...} }
collections: { fishdex: { [speciesId]: { caught, biggest } } }
achievements: { [id]: Date }
cosmetics: { owned: [ids], equipped: { title, background, theme, badge } }
stats: { fishCaught, mined, worked, crimes, robsWon, robsLost, heists,
         gambling: { wagered, won, lost, biggestWin, byGame } }
settings: { dmReminders }
migratedFromV2: bool
```

**Other models**

| Model | Fields | Notes |
|---|---|---|
| MemberLevel (per server) | `{ guildId, userId, xp, level, messages, voiceMinutes, lastXpAt }` | unique index `guildId+userId` |
| Guild | `levels { announce: channel/same/dm/off, channelId, rewards[{level, roleId}], stackRewards, noXpChannels[], multipliers[{targetId, mult}], voiceXp, doubleXpUntil }`, `drops { enabled, channelIds[], perHour }`, `events { channelId }`, `modLogChannelId`, `gamblingEnabled` | |
| Transaction | `{ userId, delta, field: wallet/bank/item, itemId?, source, meta, at }` | indexed by user and time; feeds `/eco stats` |
| ShopRotation | `{ day, stock[{ itemId, price, remaining }] }` | |
| Raid | `{ guildId, bossId, hp, maxHp, damage { userId: n }, endsAt, status }` | |
| CommunityGoal | `{ guildId, metric, target, progress, contributors, endsAt, rewarded }` | |
| Season / SeasonScore | `{ number, startsAt, endsAt }` / `{ season, userId, points }` | |
| Warning | `{ guildId, userId, modId, reason, at }` | |
| RolePanel | `{ guildId, channelId, messageId, style: buttons/select, roles[{ roleId, label, emoji }] }` | |
| Afk | as today | |

Trade, duel, heist lobbies and crash rounds are short-lived, so they live in memory. Their final settlement is one DB transaction, so a restart mid-trade loses nothing.

## 4. Feature notes and decisions

- **Account level (global)** vs **chat level (per server)**:
  - always labelled "Account Lv" and "Server Lv"
  - separate curves in `content/levels.ts`
  - the account level gates content: jobs, tools, crime, heist, gambling caps.
- **Chat XP:**
  - 15–25 XP per message, 60s per user
  - ignores bots, messages under 5 characters and command invocations
  - voice XP is 10/min when the user is not alone, muted or deafened
  - multipliers per channel/role, plus double-XP weekends.
  - **No privileged intents (owner decision 2026-11-26).** OctBot never reads message text: any message counts, and the 60-second cooldown is the only limit.
- **Bank capacity** = base + per-level growth + bank notes. Wallet is robbable, bank is safe.
- **Work minigames:** unscramble (modal), quick maths (buttons), emoji memory (buttons), colour click. All are pure functions in `lib/minigames.ts`, so they're testable.
- **Gambling:**
  - Each game is a pure state machine (`services/gambling/*`) plus a thin renderer.
  - The house edge, min bet and level-scaled max bet live in `content/gambling.ts`.
  - Crash uses a precomputed crash point from a seeded RNG and is settled atomically.
- **Rob:**
  - Requirements: the target was active in the last 24h, the robber holds a minimum wallet, and success odds depend on the level difference and items.
  - **Counterplay:** a padlock is consumed to block a rob, a guard-dog pet lowers the odds, and the victim gets a 30s "🚨 Catch them!" button.
  - Failure means a fine, which can also land the robber in jail.
- **Polls:** Discord's native poll API.
- **Tickets:** removed before launch (owner decision 2026-11-26: OctBot launches with no privileged intents and focuses on economy and music).
- **Roles:** button/select role panels replace emoji reaction roles. Autorole was removed before launch (it needed the Server Members intent).
- **Music:**
  - **YouTube behind the scenes (owner decision 2026-11-26, replacing "No YouTube, ever").** Songs are played from YouTube Music when it has them: the official Lavalink YouTube plugin (`dev.lavalink.youtube:youtube-plugin`), signed in with OAuth on a **throwaway Google account, never a personal one** (docs/DEPLOY.md, "YouTube sign-in"). Players never see YouTube: YouTube links stay refused, YouTube URLs are never shown (a song from Spotify links to its Spotify page), and `/help` never mentions it. **Playback is never charged for**; premium music perks stay features only. If YouTube blocks the server (bot check, sign-in wall, rate limit) or fails 3 times in 10 minutes, it's logged once ("YouTube blocked") and skipped for 15 minutes; a failed YouTube track is replaced by the same song from SoundCloud (`music/youtube.ts`, `music/resolve.ts`). On the server, signatures come from the `yt-cipher` container, and the plugin is pinned to snapshot e41dd95, because release 1.18.2 lacks the TV-client fix for "The page needs to be reloaded" (youtube-source #226/#233). Move back to a release once one includes it.
  - **Sources:** YouTube Music (found with `ytmsearch`, played behind the scenes), SoundCloud (fallback), Bandcamp, public https audio links and uploaded audio files. No radio and no live streams. Autocomplete suggests from Spotify (re-ranked by Deezer popularity), or SoundCloud without Spotify keys. A picked or top Spotify song is matched on YouTube Music first (artist, title, version, length within ±3 s; official audio / "Topic" uploads over music videos), then SoundCloud (no 30-second previews); a song with no upload naming the artist isn't played. Plain text without Spotify keys: YouTube Music's top result, else SoundCloud's. Every Spotify song is found by its ISRC on YouTube Music first (exact title/artist/length only), then artist + title. Spotify playlists and albums are read from Spotify's public embed page (`music/spotifyEmbed.ts`): since 2026 the Web API refuses playlist items (401) and album track lookups (403) for our app, and LavaSrc's anonymous token is broken; the embed lists up to 100 tracks, Spotify-made playlists included; private playlists get a clear reply. Suggestion text submitted as text ("Title - Artist [m:ss]") is parsed, never searched literally. Suggestions and Enter: whole-title matches first, then most popular (Deezer rank, as Spotify no longer gives apps popularity). Leaving voice: straight away when the last listener leaves (counted from voice states, not the member cache), 3 minutes after the queue ends, 3 minutes after `/join` if nothing plays; a once-a-minute sweep (also at startup) leaves channels the bot sits in without a player, which a restart leaves behind. `/join`; `/leave` for whoever started the music, someone alone with the bot, or Manage Channels. There is no 24/7 mode yet (a Premium idea). The now-playing song is shown as the voice channel status (`music/voiceStatus.ts`, PUT /channels/{id}/voice-status, needs Set Voice Channel Status): set on each new track, cleared when the music stops or the bot leaves, never over someone else's status (Discord reports every status, and we remember ours); `/settings` → Music turns it off. Spotify links need `SPOTIFY_CLIENT_ID` / `SPOTIFY_CLIENT_SECRET`.
  - **SoundCloud fix (test bot only):** SoundCloud moved to AAC streams that Lavalink 4.2.2 can't decode (lavaplayer issue #204). The test bot's local Lavalink (`lavalink server/Lavalink-soundcloud-fix.jar`, picked by `start.sh`) is 4.2.2 built against lavaplayer PR #202, plus a local patch so one unplayable (DRM-protected) result no longer fails a whole SoundCloud search (the patch is in lavaplayer's `extractTracksFromSearchResults`; worth proposing upstream). **Switch to the official release once #202 (or an equivalent fix) is merged and released, but first check that the release also skips DRM-protected search results (search for a song with DRM results and confirm the search still returns the playable ones). If it doesn't, keep our patched build until it does.** Docker (7c): the `lavalink` container runs the official build, or the patched jar when `LAVALINK_PATCHED=true` and `lavalink/Lavalink-soundcloud-fix.jar` has been copied to the server (docs/DEPLOY.md); with the official build, song search answers "Song search is temporarily unavailable…".
  - **Before monetizing:** re-check SoundCloud's API terms (Lavalink streams SoundCloud without a registered SoundCloud app) and Spotify's developer terms (using Spotify metadata to find songs elsewhere). Premium music perks stay features only (24/7 for the normal queue, saved playlists, filters), never playback itself: playback is never charged for. Re-check YouTube's terms too before monetizing anything near music.
  - A Components V2 now-playing panel (album art, requester, time + emoji progress bar, 11 pieces) refreshed every 15s while playing (global edit cap; stops once 10+ newer messages bury it), with Back / Play-Pause / Skip / Loop / Controls; Controls opens volume, shuffle, queue, seek and stop privately.
  - Never mention YouTube in `/help`, the bot description or directory listings.
  - **Strict matching (2026-12-02, `music/strict.ts`):** a song (from Spotify/Apple, a suggestion, or a playlist) plays only as the original. Lookup order: its ISRC on YouTube Music, then "artist title" on YouTube Music, then YouTube, then SoundCloud. A result must name one of the listed artists, be within ±7 s, and not be a version nobody asked for (remix, demix, sped up, slowed, reverb, nightcore, 8D, live, cover, karaoke, instrumental, acapella, extended, clean, edit); single-letter titles like "F.N" match. When nothing passes, `/play` offers up to 3 closest versions as buttons (title · source) and plays nothing until one is picked; the dashboard names them; playlists skip and count them. Outcomes are counted per day (counts only) in `/eco stats`. 5 failed YouTube searches in a row post one alert to the error channel, and `/health` says "YouTube is having trouble".
  - **Voice channel status** (the song, or TTS mode): any status starting with our music/TTS icon (or 🎵 / 🎙️) counts as ours, even after a restart. If someone disconnects the bot by hand, its status can't be cleared (Discord needs the bot in the channel), so it stays until the bot joins that channel again (it then shows the current song or clears it) or the startup cleanup runs while the bot is in it. Statuses starting with anything else are never touched.
- **Images (`@napi-rs/canvas`):**
  - rank card, profile card (badges, title, prestige), level-up card
  - streak calendar, crate reveal and fishdex grid
  - Cards are cached per user for 60s to avoid re-rendering on spam.

## 5. Phase checklist

Each phase ends with `tsc --noEmit`, `vitest run`, a boot test against Discord, a commit, and a short summary to you.

- [x] **1. Foundation:**
  - TS strict project (tsx dev, tsc build), zod env, Mongo connect (fail fast), command/component/modal router, deploy script (guild/global)
  - embed palette, formatting, amount parser, RNG, models
  - economy service with atomic ops and transaction log, cooldown service, scheduler skeleton, error logging channel
  - Vitest with in-memory replset: economy service tests (concurrency included), amount parser tests.
- [x] **2. Core economy** (split: **2a done** — balance/bank, daily/weekly/streaks, work + jobs + minigames, mine, fish + fishdex, tools, beg, search; **2b done** — hunt, dig, crime/jail/bail, items/inventory, shop rotation, sell, use, crates, consumables, titles and themes. Padlocks and the guard dog move to Phase 4 with /rob; profile backgrounds to Phase 3 with profile cards):
  - balance, bank (capacity), daily/weekly/streaks and streak calendar
  - work with jobs and 4 minigames, mine (tunnels, durability, gems), fish (reel timing, fishdex), hunt, dig
  - beg, search, crime/jail; item system, inventory (paginated with filter), use, sell (incl. by rarity), iteminfo
  - shop with daily rotation, buy, crates with reveal animation, consumables, cosmetics.
- [x] **UX pass (between 2b and 3):** /menu hub with First steps, one Shop (tools inside), Inventory with item screens, sell confirmations, item locks, Wardrobe, Balance with amount boxes, Jobs, Fishdex, Help, Jail; breadcrumb titles and next-step rows on every activity. Menu screens are pure functions of (path, profile) with the path in the button ID; a crawler test checks every reachable screen against Discord limits and the menu rules.
- [x] **Icon pass:** Tabler icon set as application emojis (`scripts/icons/*`, `src/content/icons.ts`), three colour versions: brand blue for screen titles, white on green/blue buttons, grey inline; rarity and veteran badges in fixed colours. Embed side colour is the brand #6066AE everywhere except success/warning/error results. Contact sheet: `docs/icons-sheet.png`.
- [ ] **Veteran set** (see §9): cosmetics, badges, badge slot and rank card frames done; awarding and the welcome-back message in Phase 7.
- [x] **3. Levels** (built: `/rank`, `/profile`, `/achievements`, `/prestige`, `/levels` admin; chat XP with a 60s DB-guarded cooldown, voice XP job, reward roles, announcements with a level-up card; cards in `lib/cards.ts` with bundled OFL fonts; 49 achievements (7 hidden); prestige to level 35 with tokens, 5 perks and prestige cosmetics; unlocks use the best-ever level so prestige never re-locks or re-pays crates; card backgrounds in the shop. Server leaderboards stay in Phase 5.) (includes crime achievements and titles: e.g. *Light Fingers* for 50 pickpockets, *Master Hacker* for 25 ATM hacks, *Art Thief* for stealing The Mona Octa, *Repeat Offender* for 25 arrests — stats are already tracked in `stats.crimeWins`, `stats.crimeLoot`, `stats.crimesFailed`)
  - chat and voice XP, level rewards, announcements and level-up card, rank card, profile card
  - account levels and unlocks, prestige 0–10 with badges and a prestige shop
  - 40+ achievements, some hidden.
  - Veteran rank card frames/backgrounds (one per tier); badge and title on rank cards, leaderboards and level-up messages.
- [x] **4. Gambling + social** (built: coinflip, slots, blackjack, high-low, roulette, crash with tested house edges and a ₪2.5M per-round cap; /casino; /settings gambling; rob with padlock, guard dog and a 30s escrowed getaway the victim can catch; NPC-vault heist lobby; reaction duel; trade window; give (5% tax) and gift; coins in trades and duel pots taxed like give):
  - blackjack, slots, coinflip, high-low, roulette, crash, gambling stats
  - rob with counterplay, multiplayer heist lobby, duel, trade window, give (tax), gift.
- [x] **5. Retention & events** (**5b done**: chat drops, weekly boss raids and community goals, pets, business, monthly seasons with a season board and rewards; Achievements/Leaderboards/Season/Prestige grouped under Progress in the menu; **5a done**: daily/weekly quests with rerolls and bonus chests, opt-in DM reminders, leaderboards with the brief's six boards plus fishdex and achievements; **5b next**: drops, raids, community goals, pets, business, seasons):
  - daily/weekly quests (reroll, bonus chest), DM reminders
  - random drops, weekly boss raids, community goals, pets, business expansion (manager auto-collect, events, offline cap)
  - seasons and leaderboards (6 metrics, server/global, paginated).
- [x] **6. Utility port** (**6a done**: music with a now-playing panel, moderation with mod log and warnings; music panel redesigned as a Components V2 container with an emoji progress bar, Back/history and private Controls; **6b done**: `/rolepanel` (buttons or menu, dangerous-permission and role-order checks), `/afk`, `/avatar`, `/userinfo`, `/serverinfo`, `/poll`, and `/settings` as one dashboard):
  - music as slash commands with a control panel
  - ban, kick, timeout, purge, warn/warnings and mod log
  - **Mod log from the audit log (2026-12-02):** every audit log entry not made by OctBot (OctBot's own commands post their own entry with a case number, so each action is logged once) goes to the mod-log channel, by category (`/settings` → Moderation, all on by default; `services/auditLog.ts`). Needs the GuildModeration intent (not privileged) and View Audit Log (`/settings` warns without it). Unknown future action types are logged as "Other". Discord groups some repeats (voice moves and disconnects, deleted messages by the same person) into one entry and only sends an event for the first, so later repeats in a group aren't posted; the title shows "(N actions)" when the first event already counts several. Nothing is stored.
  - role panels. Removed before launch (no privileged intents, 2026-11-26): welcome messages and card, autorole, tickets, the invite filter
  - afk, avatar, serverinfo, userinfo, ping, poll, interactive help, `/settings` dashboard.
- [ ] **7. Polish.** Split so the live database is only touched after the owner has checked the dry-run:
  - **7a (done):** the migration script, the on-demand import and guild settings import, with tests on synthetic v2 data. The owner then copies the live data to a local database (`mongodump`, read-only), runs `--dry-run` against the copy, and checks the summary.
  - **7b (done):** `/eco give/take/reset/log/stats` (owner only, hidden from /help; stats net player-to-player moves, wallet↔bank and `migration.v2` out, group sources so gambling shows the house edge, daily money-supply snapshots at 00:01 UTC), the legacy reaction-role listener (decision 2 in §7; the 50 old `reactionroles` entries) (the 30-day prefix notice was removed before launch: it needed Message Content). Old reaction roles: loaded from `reactionroles` at startup, roles with moderator powers are never given, and the server owner gets one DM asking them to move to /rolepanel.
  - **7c (built, owner deploys):** Docker (bot image, Lavalink container with the optional patched jar, daily backups, a staging-only replica-set Mongo for a **copy** of the data), `.env.example`, and docs/DEPLOY.md: any Ubuntu server, Google Cloud (e2-medium in Toronto, ~$35/month, budget alert, end of trial), staging, everyday tasks, going live, moving hosts. Still to do: BALANCE.md and README.
  - **7d (done, launched 2026-11-26, v3.0.0 on `main`):** runbook in docs/DEPLOY.md "Going live". Built before it: v2 code removed (`npm start` runs `dist/index.js`); `/eco` registered only in `OWNER_GUILD_ID`; offsite backups to a Cloud Storage bucket (`offsite` container, `BACKUP_BUCKET`, 30-day lifecycle); `deploy/rollback.sh` (restore + drop collections created after the backup, using the `.collections.txt` from copy-live-db); server join/leave log; no relaunch announcement (owner decision 2026-11-26; the bot's status says `/menu • octbot.xyz` since 2026-12-02); v2 profiles never imported are deleted 12 months after `LAUNCH_DATE` (daily job, docs/PRIVACY.md); docs/TERMS.md and docs/PRIVACY.md (CONTACT_EMAIL placeholder must be replaced before the portal links). Review fixes: rob fines read the robber's wallet inside the transaction, trades re-check locked/tradable when settling, direct music links must resolve to public addresses.
  - Full list:
  - `migrate-v2-to-v3.ts` (idempotent, `--dry-run`, summary), `/eco` owner tools and `/eco stats`
  - Veteran tiers awarded by the migration (counts in the dry-run summary); one-time welcome-back message on a veteran's first v3 command
  - Remove `ANTI_ALT_*` overrides from the production `.env` (the real bot logs an error at startup if they weaken the defaults)
  - The migration sets `account.best` to the migrated level (unlocks and level achievements read it)
  - No privileged intents: in the developer portal, Message Content, Server Members and Presence can all be switched off (the bot never asks for them)
  - `/eco stats` shows **coins created vs destroyed per day** (from the Transaction log: creation sources like activities, quests, drops and payouts, vs destruction like repairs, purchases, taxes, the casino edge and prestige wipes), net inflation, and the money supply over time, so real inflation can be watched after launch
  - BALANCE.md and README
  - Docker update (replset Mongo, build step), `.env.example`
  - full test pass, live run and fixes.
- [ ] **8. Premium** (future; see §10).
- [ ] **9. Growth** (see §12).

## 6. Migration mapping (`scripts/migrate-v2-to-v3.ts`)

| Old | New |
|---|---|
| `coins` | `wallet` (clamped, see below) |
| `bank` | `bank`, clamped to the new capacity; overflow goes to `wallet` |
| `level` / `xp` | `account.level` / `account.xp` (re-fit to the new curve, never lowered) |
| `prestige`, `streak`, `lastDaily` | same |
| `Mine.toolTier` | owned pickaxe item at full durability |
| `Items.*Fish`, `FishingRod`, `Cookies`, `Shirt`, `Pants` | inventory items (fish map to the new species by rarity; Shirt/Pants/Cookies become collectibles) |
| `Company.workers` / `hasManager` / pending wages | one starter business with equivalent workers and manager; pending wages paid out once |
| guild `welcomeID`, `autoRoleID`, `InviteLinks`, `ticket.*` | not carried over (the features were removed before launch) |
| old `autoroles` collection | not carried over |

**As built (7a).** The details:
- **Conversion.** `src/migration/v2.ts` holds pure functions shared by the script and the on-demand import (`services/legacyImport.ts`), so a profile converts the same way whichever path imports it first.
- **Coins (owner decisions, 2026-11-26).** Corrupt profiles (wallet or bank above ₪15.4M) are reset to at most ₪100k and get base Veteran only. Profiles with zero command uses above ₪100k (grants like ₪10,001,000) are reset to ₪100k as well. Everyone else: wallet + bank + wages owed, capped at ₪500k in total. The capped total keeps the v2 wallet/bank split (scaled), the bank part is limited to capacity at their level, and overflow goes to the wallet (`migrationCaps` in `src/migration/v2.ts`). Dry run on the copy: ₪12.8M carried over by the 445 up front, ₪55.0M dropped, 3 granted resets.
- **Items.** Each stack sells for at most 10% of the player's coin cap and holds at most 10,000, so items can't get around the cap.
- **Fish.** Mapped by old value, not by name: Common → Perch, Rare → Salmon, Mythic (₪3k in v2) → Octopus (epic, ₪2k), not the ₪40k Kraken.
- **Other items.** Shirt, Pants and Cookies become the new `v2_*` collectibles. A v2 FishingRod becomes an equipped Fiberglass Rod.
- **Business.** v2 workers become a Lemonade Stand with at most 10 workers, plus the manager if they had one.
- **Duplicate v2 docs** for one user are merged:
  - balances, level and streak come from the most active doc, never summed;
  - commands are combined as a union;
  - items take the highest count from any single doc;
  - the join date is the oldest one.
- **Transaction log.** Imported coins are logged with source `migration.v2`. `/eco stats` must leave that source out of "coins created".
- **v3 profile already exists.** If a qualifying v3 profile was made before the migration ran, it keeps its balances and only gets the tier.
- **Server settings** aren't carried over: all v2 ones belonged to features removed before launch (welcome, autorole, tickets, invite filter).
- **Running it.** `scripts/copy-live-db.sh` dumps live to `~/octbot-backups` (read-only) and restores it into a local `octbot_v2copy`. Then run `npm run migrate -- --uri <local copy> --dry-run`. The script refuses a hosted URI without `--live`, and refuses to write to one without `--i-have-a-backup`.

The script never deletes old collections. Each user doc is marked `migratedFromV2`, so re-running the script skips users already converted. `--dry-run` prints the full summary without writing.

**Up front vs on demand (approved 2026-11-24).** Only profiles with real activity are migrated up front: the same rule as the Veteran tier (§9), **445 of 77,801** old profiles (444 from 2021–22, 1 from the April 2026 relaunch; read-only count from the live data). The other ~77,356 (most never ran a tracked command) are left in `profilemodels` and imported **on demand**. The import runs inside **every** profile-creation path (`ensureUser`, `loadProfile`, `loadProfileDetailed`), not just a player's own first command, so looking someone up (`/balance @x`, `/profile @x`) or paying them can't create a blank v3 profile ahead of their import. The import and the creation are one atomic upsert built from the old document (marked `migratedFromV2`), so a race can't import twice or lose coins sent to them. Veteran tiers are computed over all 77,801 old profiles, so nobody who qualifies is missed; anyone imported on demand didn't meet the activity rule and gets no tier. After import: `account.best` is set, and board values are refreshed immediately (not left for the next startup). `createdAt` is backdated to the old profile's creation time **only for the 445 active profiles**; on-demand imports keep `createdAt = now`, so dormant old accounts can't skip the 3-day anti-alt rule.

## 7. Decisions (approved)

1. **Corrupt balances:** wallet, bank, items and workers are capped at a ceiling derived from the late-game numbers in BALANCE.md (not a fixed number). Veteran tiers are based on old activity, never balance (see §9).
2. **Old reaction roles** keep working through a legacy listener; admins get a one-time nudge to move to `/rolepanel`.
3. ~~Prefix notice~~ for 30 days after launch: removed before launch (it needed the Message Content intent).
4. **Gambling** has a per-server toggle, on by default.
5. **Seasons** are monthly; Season 1 starts 2 weeks after launch.
6. **Process:** work on the `v3` branch; never write to the live database during development (enforced in code — see `config/env.ts`); take a `mongodump` backup before any migration; run the migration with `--dry-run` against a copy first and show the summary.
7. **No privileged intents:** chat XP is cooldown-only (no message-length check); "this server" leaderboards use the players who earned XP here.

## 8. Original questions

1. **Corrupt balances.** About ₪1.5 × 10⁵⁷ can't be kept. Options:
   - (a) clamp any wallet/bank above a sane ceiling (e.g. ₪10M) down to that ceiling
   - (b) reset everyone's coins for a fresh 3.0 economy, keeping items, levels and streaks
   - (c) clamp, and also give long-time players a "Veteran" badge so nobody feels robbed.

   My recommendation is **(c)**.
2. **Old emoji reaction roles** (50 entries in `reactionroles`, live in servers). Slash-only and role panels replace them. Options:
   - (a) keep a small legacy listener so existing reaction-role messages keep working
   - (b) drop them, so server admins rebuild with `/rolepanel`.

   My recommendation is **(a)** until admins migrate.
3. **Slash commands vs the prefix:** dropping `!` means people type `/`. Do you want a temporary `!` reply saying "OctBot now uses slash commands, try `/help`"? I'd recommend yes, for about a month.
4. **Gambling availability:** the brief says in-game currency only, which is how I'll build it. Do you also want an admin toggle to disable gambling per server (some servers dislike it)? I'd recommend yes.
5. **Season length:** monthly, as the brief suggests?

Nothing gets cut from the brief. If something turns out not to be workable, I'll tell you rather than stubbing it.

## 9. Veteran set (players from the original bot)

Thresholds proposed from a read-only look at the live data (77,801 profiles; 76,671 never ran a tracked command). The old bot's `level` field barely moved (only 382 profiles above 0, max level 3) and nobody prestiged, so tiers use **command uses** (entries in `commands_cooldowns`, repeats included; this is how the counts below were measured, confirmed by the 7a dry run on a copy) and join date instead. **Approved 2026-11-23.**

| Tier | Rule | Count |
|---|---|---|
| **Veteran** | 2021–22 profile with ≥2 command uses, or items beyond the starting Shirt and Pants, company workers or miners, or a claimed top.gg vote (`topggrewards: 'Claimed'`); 2026 profiles with XP/mining/items | **445** (18 of them corrupt) |
| **Elite Veteran** | 2021–22, ≥8 command uses, not corrupt | **64** |
| **Founder** | joined before 2021-06-01, ≥5 command uses, not corrupt | **23** |

Corrupt = wallet or bank above ₪15.4M or negative; those players get base Veteran only.

Each tier includes the ones below it:

| Tier | Title | Badge (Tabler) | Theme |
|---|---|---|---|
| Veteran | Veteran | shield | Classic Oct #6B32A8 |
| Elite Veteran | Elite Veteran | shield-star | Elite Amethyst #8E44AD |
| Founder | Founder | crown, gold #AF810E (3.5:1 on both themes) | Founder Gold #AF810E |

Rules: never sold or tradable, never earnable after launch (`exclusive: 'veteran'` in `content/cosmetics.ts`; the shop and `/buy` skip them). The badge shows before your name on `/balance`, rank cards, leaderboards and level-up messages; players can hide it in the Wardrobe. Granted by `services/veteran.ts` during the migration only. Welcome-back message (once, on the first v3 command): thanks them, shows their tier and unlocks, with an **Equip now** button to the Wardrobe.


## 10. Phase 8: Premium (future, not built; owner chooses A or B later)

**One check everywhere:** `src/services/premium.ts` exports `isPremium(user)` and `isPremiumServer(server)`, both always `false` today. Every perk below must be gated only through these, so switching premium on (Discord Premium Apps entitlements, read from the interaction) is one change in that file plus the perks.

### Option A: cosmetic and convenience VIP (no income advantage)

- **Player VIP:** VIP badge and name colour on cards and leaderboards, an exclusive cosmetic each month, animated card backgrounds, +1 quest reroll per set, bigger inventory (if limits are added), more reminder options (several hours, quest-ready alerts), early access to new features.
- **Server VIP:** 24/7 music, saved playlists, audio filters (music perks are features only, never playback itself: free and premium play the same sources), more level-reward roles (e.g. 25 → 50), custom drop chests (admin-picked names and art; rewards stay the same).

**Balance impact:** none on coins or XP. The extra reroll lets a VIP swap an awkward quest for one they'd finish anyway, so it lets them finish slightly more quests: at most one more quest a day (≈ ₪250–2,900 by level), under 1% of income.

| Stage | Free ₪/active hour | VIP (A) ₪/active hour |
|---|---|---|
| New | ₪15,187 | ₪15,187 |
| Early (lv 5) | ₪29,778 | ₪29,778 |
| Mid (lv 15) | ₪59,165 | ₪59,165 |
| Late (lv 35) | ₪109,959 | ₪109,959 |

### Option B: Option A plus small boosts

- **Boosts:** at most **+15% account XP** and **+10% coins from activities** (work, mine, fish, hunt, dig, beg, search, crime). Never crate odds, drop odds, loot rarity or any gambling chance.
- **Rankings:** boosted earnings are excluded from seasonal points (already counted per activity, not per coin) and from the net worth / rich-list board. That means tracking `boostedEarnings` separately and subtracting it from `board.netWorth`.
- **Casino:** boosts never touch gambling. Either bets can't use boosted coins (needs a separate "boosted" balance, complex), or the casino simply has no premium effects and the per-round cap stays the same. **Recommended:** the second, simpler choice: VIP boosts never apply to gambling payouts, and the casino rules and edges are identical for everyone.

**Balance impact (from the balance model, net coins per active hour):**

| Stage | Free | VIP (B, +10% coins) | XP/hour free → VIP |
|---|---|---|---|
| New | ₪15,187 | ₪16,705 | 801 → 921 |
| Early (lv 5) | ₪29,778 | ₪32,756 | 1,029 → 1,183 |
| Mid (lv 15) | ₪59,165 | ₪65,081 | 1,029 → 1,183 |
| Late (lv 35) | ₪109,959 | ₪120,955 | 1,029 → 1,183 |

Level 35 (first prestige) takes **65 h free vs ~57 h VIP**. The +10% stacks with prestige, Golden Touch, the parrot and coin boosts, so the multiplier cap tests need a premium case, and late-game sinks (tool wear 10–15%) should be rechecked.

### Risks (both options)

- **Discord Premium Apps eligibility:** the developer must be **18+**, in a **supported country**, with a verified team and payout account; the app must follow Discord's monetization terms (no gambling with real-money value, no selling Discord-wide perks). Check the current eligibility list before choosing.
- **Under-18 audience:** OctBot's players skew young. Paid perks must be clearly priced, never pushed in DMs, and not tied to time-limited pressure. Purchases happen in Discord's own flow, which handles parental controls, but the bot shouldn't advertise in kids' servers.
- **Gambling and loot boxes:** coins have no real-money value and can't be bought or cashed out. Keep it that way. Premium must never buy coins, crates, crate odds, drop odds or casino chances. Option B's coin boost feeds the casino indirectly; excluding boosts from gambling (above) keeps "paying" and "gambling" apart. Several countries (e.g. Belgium, the Netherlands) treat paid randomised rewards as gambling, which is another reason crates stay out of premium entirely.
- **Fairness:** Option A is fair by design (cosmetics and convenience only). Option B is pay-to-progress at a small scale; mitigated by keeping VIP out of seasonal and net-worth rankings, capping the boost at +10% coins and +15% XP, and keeping prestige, achievements and Veteran items earnable only by playing. Expect some players to see any boost as pay-to-win.
- **Server VIP:** 24/7 music raises hosting and Lavalink load, so price for it. Custom drop chests must stay cosmetic (same reward table) to avoid server owners selling "better drops".

## 11. Aspirational sinks for rich players (Phase 5 polish or right after launch; not built)

**Why:** at level 35 the only big sinks are tool wear (~10% of gross) and the prestige wipe. Everything else (pet food, taxes, casino edge, cosmetics) is about 4% combined (BALANCE.md, "Combined daily income"). **Target:** non-prestige sinks remove **~15%** of a level-35 player's gross income (~₪41k/day of ~₪272k), so ~₪14k/day more than now.

- **Luxury cosmetics (₪500k–5M):** prestige-looking titles, themes and **animated card backgrounds** (rendered as short animated images; needs a GIF/APNG card path), plus a **limited monthly item** (sold for one month only, never again; shows the month on the profile).
- **Status collectibles on the profile card:** a house, car, yacht, trophy shelf, aquarium (fishdex-themed): a "collection" row on `/profile`, each piece with tiers (₪250k → ₪5M). Pure status; no income effect, so it doesn't feed back into the economy.
- **Pet accessories and evolutions:** collars, hats and beds (cosmetic, shown on `/pet` and the profile card), and an **evolution** at pet level 10 (expensive, cosmetic form change; the perk stays the same so it isn't pay-to-win).
- **Server contributions:** donate coins to this week's **raid pot** (adds to the reward pool for everyone who fights) or **community goal** (adds a bonus to the goal reward). Donors get a "Patron" badge for the week and the server gets a small, capped, server-wide perk (e.g. +5% drop chance in that server for a day). Donations are destroyed (or capped below their value when paid back out) so the net effect is still a sink, and they count toward the weekly giving limit so they can't launder coins between alts.

**How to check the target:** add each sink to `scripts/income-report.ts` with a "rich player" assumption (e.g. one luxury item a month, one collectible tier every two weeks, a weekly donation) and a test that non-prestige sinks are 12–18% of level-35 gross.

## 12. Phase 9: Growth (planned, not built)

- **`/vote` (top.gg; built 2026-12-02, replacing the earlier "small coins, no crate" plan at the owner's request):** a Vote Crate every 12h (untradable, coins scaled by level, two on weekends), a vote streak (Rare Crate at 7, Loyal Voter title at 14, Epic Crate + card background at 30), a monthly badge for 20+ voting days, and server vote parties. Webhook (Authorization secret, rate-limited) with a "Check vote" fallback; one atomic update per vote, so never rewarded twice. A "Vote ready" link in `/menu` and opt-in DM reminders: the only vote prompts (no nagging elsewhere). 6–7% of daily income (BALANCE.md "Votes"). Setup and the listing text: `docs/TOPGG.md`.
- **Referral rewards:** both the inviter and the invited server get a reward, only once the new server reaches **5+ eligible active players over 3 days**, where "eligible" uses the anti-alt rules (`services/antiAlt.ts`). One reward per new server (ever, even if the bot is re-added), capped per player per month. Counted in BALANCE.md and the income report.
- **Music + economy crossover:** listening in voice earns **voice XP only (no coins)**, using the existing voice XP rules (same cooldown, AFK/muted/alone checks and caps). No new XP source on top.
- **Footer tips:** discreet tips in the footer of major embeds (support server link, a cool command to try), rotated, never more than one per message, **no upsells** (no premium or vote nagging).
- **Directory / App Directory checklist:**
  - Terms of Service and Privacy Policy pages (hosted, linked in the developer portal)
  - banner and screenshots of the menu, cards and raids
  - a support server
  - tags: Economy, Music, Social.
- **Premium guard:** any growth perk tied to premium must still follow §10: no paid crates and no coin boosts beyond Option B's limits (+10% activity coins, +15% XP).

## 13. December 2026 round (spec 2026-12-02)

**All seven done and deployed (2026-12-02).** Still to set in the VM's `.env`: `FEEDBACK_CHANNEL_ID` and `ALERT_WEBHOOK_URL` (then `docker compose up -d`).

1. **Winter event (2026-12-18 00:00 UTC → 2027-01-02 00:00 UTC; `content/winter.ts`, dates overridable on the test bot):**
   - **Snowflakes:** a separate event currency (an untradable item). It comes from three places:
     - snowflake drops in the servers' drop channels, using the same chat rules as coin drops: 2–4 each, their own daily cap of 15 grabs;
     - +3 with every `/daily`;
     - the holiday boss.
   - **Holiday boss:** the Frost Giant replaces the weekly boss in the event's raid weeks (Dec 21 and Dec 28). On top of the usual rewards, everyone who hit it gets 10 snowflakes and a Gift Crate; the top 3 get 25 snowflakes.
   - **Gift Crate:** untradable. Contains coins, snowflakes and a chance of boosts. Its value is counted in BALANCE.md.
   - **Snowflake shop** (`/winter`):
     - Gift Crate: 20 snowflakes
     - "Snowbound" title: 60
     - "Winter 2026" badge: 100
     - "Winter 2026" card background: 150

     The cosmetics are `exclusive: 'event'`: never sold again or re-earnable.
   - **Ending:** on 2027-01-02 everything turns off by date (no job needed): no more snowflake drops, daily bonus, Frost Giant or shop. Leftover snowflakes stay as a worthless keepsake, and Gift Crates can still be opened.
2. **`/feedback`:** a modal with "What happened?" and "What did you expect?". It's posted to `FEEDBACK_CHANNEL_ID` with the user, server and time; 3 per user per hour. Privacy Policy: feedback text, user ID and server go to the developer's private channel.
3. **CI (GitHub Actions):** on every push and PR to `main`, run `npm ci`, the typecheck and the full test suite (with dummy env values).
4. **Monitoring:**
   - A `/health` endpoint, used by the Docker health check and by a free external uptime monitor at `http://34.0.43.199:8093/health` (on the already-open webhook port).
   - `ALERT_WEBHOOK_URL`: a Discord message when the gateway has been disconnected for more than 2 minutes (and when it's back), on startup failure, and on a crash loop (3 starts within 15 minutes).
5. **Command usage stats:** uses per command per UTC day (command name and count only, no user data); `/eco stats` shows the last 7 days.
6. **Removals:** `/poll` removed (2026-12-02). **Legacy reaction roles: remove on 2027-01-15** (⏰ marked for removal): delete `services/legacyReactionRoles.ts`, its listeners in `index.ts` (MessageReactionAdd/Remove), the startup load in `events/ready.ts` and the owner DM; the GuildMessageReactions intent and reaction partials can go too.
7. **Dependabot:** weekly and grouped, for npm, Docker (`Dockerfile`, `tts-engine/Dockerfile`), docker-compose images and GitHub Actions.

## 14. Backlog (not urgent)

- **Commands page generated from the bot (owner, 2026-12-02):** the website's Commands page (`../website/src/content/commands.ts`) is hand-kept today. Generate it from the bot's command definitions instead: either the bot's deploy script writes a `commands.json` (name, description, category, options; owner-only and hidden commands marked) that the website build reads, or the private dashboard API serves the list. Add a test or build check that fails when a public command is missing from the page; deliberate omissions (owner tools, /bail, /iteminfo, /ping…) stay in an explicit allowlist. **Preferred (website session's take):** a signed `/internal/commands` on the private API, which the home page already re-renders hourly, so it's cached for an hour with no cross-repo build step. Keep the hand-kept list as the fallback when the bot is down, and put the missing-command check in the bot's tests (every public command is on the page or in the allowlist).
