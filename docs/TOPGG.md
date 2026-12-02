# top.gg

OctBot's page: https://top.gg/bot/741776473613926490 · vote: https://top.gg/bot/741776473613926490/vote

Vote rewards are in BALANCE.md ("Votes"); code in `content/votes.ts`, `game/votes.ts`, `services/votes.ts`. top.gg's rule: voting only adds bonuses, it never locks anything or punishes people who don't vote.

## How votes reach the bot

1. **Webhook (main path).** top.gg POSTs each vote to `http://<VM IP>:8093/topgg` with the `Authorization` header set to our secret. The bot:
   - checks the secret (constant-time),
   - rate-limits per IP (60 a minute),
   - accepts bodies up to 4 KB,
   - answers right away, then counts the vote.

   `type: "test"` votes (the dashboard's test button) are logged, not rewarded.
2. **"Check vote" button (fallback, in `/vote`).** It asks top.gg's API whether the player voted in the last 12 hours, for when a webhook went missing. It needs `TOPGG_TOKEN`.
3. **Never twice.** A vote is counted with one atomic database update that only succeeds if no vote was counted recently:
   - **Webhook:** no vote counted in the last 11 hours (allowing for delivery delays).
   - **"Check vote":** no vote counted in the last 12 hours. top.gg only says "voted in the last 12 hours", so a vote counted in that window is the same vote.

   Retries, a webhook racing the button, and double presses all lose to the first.

If a webhook is missed and "Check vote" counts the vote late, the next webhook can arrive less than 11 hours after it and be refused. Pressing "Check vote" again later counts it.

## Setup

**On the VM (`.env`):**

```
TOPGG_WEBHOOK_AUTH=<a long random secret, e.g. openssl rand -hex 32>
TOPGG_TOKEN=<top.gg → your bot → Webhooks / API token>
```

`docker-compose.yml` publishes port 8093 for the bot. Without `TOPGG_WEBHOOK_AUTH`, the bot doesn't listen at all.

**Google Cloud firewall** (once):

```
gcloud compute instances add-tags octbot --tags topgg-webhook --zone northamerica-northeast2-a
gcloud compute firewall-rules create allow-topgg-webhook --network default --direction INGRESS \
  --allow tcp:8093 --target-tags topgg-webhook --source-ranges 0.0.0.0/0 \
  --description "top.gg vote webhook (the bot checks the Authorization secret)"
```

top.gg doesn't publish fixed IPs, so the port is open to all; the secret and the rate limit protect it.

The VM's IP `34.0.43.199` is the reserved static address `octbot-ip`, so the webhook URL doesn't change. A free Cloudflare Tunnel (https, no open port) was considered: a lasting one needs a domain on Cloudflare, which OctBot doesn't have, and quick tunnels get a new URL on every restart, so it uses the firewall rule instead.

**Server count:** the real bot posts its server count to top.gg at startup and every 30 minutes (`scheduler/topgg.ts`, with `TOPGG_TOKEN`). The test bot never posts.

**top.gg dashboard** (top.gg → your bot → Edit → Webhooks):
1. **Webhook URL:** `http://34.0.43.199:8093/topgg`
2. **Authorization:** the same value as `TOPGG_WEBHOOK_AUTH`.
3. Save, then press **Send Test**. The bot's log shows `[topgg] test webhook received for <your id> (not rewarded)`. Check it with `docker compose logs --since 5m bot`.
4. Copy the bot's **API token** from the same area into `TOPGG_TOKEN` (for "Check vote").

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
