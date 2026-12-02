# top.gg

OctBot's page: https://top.gg/bot/741776473613926490 · vote: https://top.gg/bot/741776473613926490/vote

Vote rewards are in BALANCE.md ("Votes"); code in `content/votes.ts`, `game/votes.ts`, `services/votes.ts`. top.gg's rule: voting only adds bonuses, it never locks anything or punishes people who don't vote.

## How votes reach the bot

1. **Webhook (main path).** top.gg POSTs each vote to `http://34.0.43.199:8093/topgg`. The bot accepts both of top.gg's formats with the same secret (`TOPGG_WEBHOOK_AUTH`):
   - **v1** (`vote.create`): signed in the `x-topgg-signature` header (HMAC-SHA256 of the timestamp and the raw body; rejected after 5 minutes).
   - **Legacy v0**: the secret itself in the `Authorization` header.

   It also rate-limits per IP (60 a minute), accepts bodies up to 4 KB, answers right away, then counts the vote. Test events (`webhook.test`, or v0 `test`) are logged, not rewarded.
2. **"Check vote" button (fallback, in `/vote`).** It asks the v1 API (`GET /projects/@me/votes/<discord id>?source=discord`) for the player's current vote, for when a webhook went missing. It needs `TOPGG_TOKEN`.
3. **Never twice.** Both paths give the time top.gg says the vote was cast. A vote is counted with one atomic update that only succeeds if no vote was counted within 11 hours before it. top.gg allows one vote per 12 hours, so retries, a webhook racing the button and double presses of the same vote all lose to the first, and the next vote always counts. (A v0 webhook carries no vote time, so the time it arrives is used.)
4. **Server count:** the real bot posts it to top.gg at startup and every 30 minutes (v1 `PATCH /projects/@me/metrics`, `scheduler/topgg.ts`). The test bot never posts.

## Setup

**On the VM (`.env`):** `TOPGG_WEBHOOK_AUTH` (the webhook secret) and `TOPGG_TOKEN` (the v1 API token from the project's **Integrations & API** settings; v1 tokens are sent as `Bearer`, legacy tokens don't work on v1). Without `TOPGG_WEBHOOK_AUTH`, the bot doesn't listen at all.

**Transport:** port 8093 is open in the Google Cloud firewall (rule `allow-topgg-webhook`, VM tag `topgg-webhook`). The address `34.0.43.199` is the reserved static IP `octbot-ip`, so the URL doesn't change.

A free Cloudflare Tunnel (https, no open port) was considered. A lasting tunnel needs a domain on Cloudflare, which OctBot doesn't have, and quick tunnels get a new URL on every restart, so the firewall rule is used instead. top.gg doesn't publish fixed IPs, so the port is open to all; the signature or secret and the rate limit protect it.

**top.gg dashboard** (the project's Webhooks / Integrations & API settings):
1. **Webhook URL:** `http://34.0.43.199:8093/topgg`
2. **Secret:**
   - **v1:** top.gg generates the secret; put it in `TOPGG_WEBHOOK_AUTH` on the VM.
   - **Legacy form:** enter the value of `TOPGG_WEBHOOK_AUTH`.
3. Send a test. The bot's log (`docker compose logs --since 5m bot`) shows `[topgg] test webhook received for <your id> (not rewarded)`. A 401 means the secret doesn't match.

## Long description (draft)

Paste into top.gg → Edit → Long description (Markdown):

```markdown
# OctBot

**A cozy all-in-one bot: a full economy game, music, levels and more. Everything is a slash command, and `/menu` shows you what you can do right now.**

## 🎮 Economy game
- **Work, mine, fish, hunt, dig, search and beg**, with tools to upgrade and a fishdex to complete
- **Daily and weekly rewards** with streaks, **quests** and **crates**
- **Businesses** that earn while you're away, **pets** with perks, a **shop** with a daily rotation
- **Rob, duel, trade and gift** with friends (with protection for new players)
- **Casino games**: blackjack, slots, crash, roulette, high-low and more (play money only)
- **Prestige** for permanent perks, **achievements**, **seasons** and **leaderboards**

## 🏆 Levels
- Server levels from chatting and voice, **rank cards** and **profile cards** with titles, badges and backgrounds
- **Reward roles** at the levels you choose, weekend double XP, no-XP channels

## 🎵 Music
- Play songs and playlists, including **Spotify links**, with a live now-playing panel
- Queue, loop, shuffle, seek and volume; the song shows in the voice channel status

## 🗣️ Text-to-speech (coming soon)
- `/join` reads the chat aloud in your voice channel, with a few voices to choose from

## 🛡️ Server tools
- Moderation (ban, kick, timeout, warnings, purge) with a **mod log** of the audit log
- **Role panels** with buttons or menus, polls, AFK, weekly **boss raids** and **community goals**, coin drops in chat
- One `/settings` dashboard for admins

## ⭐ Vote rewards
Vote every 12 hours for a **Vote Crate** (two on weekends), keep a **vote streak** for crates, a title and a card background, and collect a **monthly badge**. Voting is always optional: it only adds bonuses.

**Get started:** add OctBot and type `/menu`.
```

**Tags:** Economy, Music, Fun, Leveling, Games. Also consider Moderation and Social.

**Don't forget:** add the **invite link** on the top.gg page (and the support server link if there is one).
