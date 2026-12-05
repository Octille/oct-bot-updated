# Deploying OctBot 3.0

This guide gets the bot running 24/7 on a server, for a beginner. Part 1 works on **any Ubuntu
server with Docker**. Part 2 covers Google Cloud, the current host. Then there are sections for
testing with a copy of the data, everyday tasks, and moving to a new host.

> **Golden rule:** only one copy of the bot may run on a token at a time. Two copies on the same token
> answer every command twice and fight over music. Before you start a bot anywhere, stop it everywhere else,
> including on your laptop (`Ctrl+C` in the terminal running `npm run dev`).

## What runs on the server

Docker Compose (`docker-compose.yml`) starts these containers, and restarts them after a crash or a reboot:

| Container | What it is |
|---|---|
| `bot` | OctBot itself, built from this repo. |
| `lavalink` | The music server. It runs the official build, or the patched SoundCloud build when `LAVALINK_PATCHED=true`. Only the bot can reach it; no ports are opened. |
| `yt-cipher` | Works out YouTube's signatures for Lavalink's YouTube plugin. Only Lavalink can reach it. |
| `backup` | Makes a `mongodump` of the database every day at 04:00 UTC into `backups/`. It keeps 14 days of backups. |
| `caddy` | https for `api.octbot.xyz` (top.gg votes, `/health`) and the website (`octbot.xyz`; `www` redirects). Gets and renews its Let's Encrypt certificates itself. The only container with open ports (80, 443). |
| `website` | octbot.xyz, from [Octille/octbot-website](https://github.com/Octille/octbot-website). Pulled as a ready-made image (never built here) and capped at 256 MB. Only Caddy can reach it. |
| `offsite` | Copies every new backup to a Cloud Storage bucket once an hour (`BACKUP_BUCKET`), so the backups survive losing the VM. Idle when `BACKUP_BUCKET` is empty. |
| `mongo` | **Only for staging** (`COMPOSE_PROFILES=staging`): a local database holding a *copy* of the data. The live bot uses MongoDB Atlas and doesn't run this. |

---

## Part 1: Any Ubuntu server with Docker

You need an Ubuntu 22.04 or 24.04 server with about 4 GB RAM, 2 CPUs and 20 GB disk, and SSH access to it.

### 1. Install Docker (once per server)

```sh
curl -fsSL https://raw.githubusercontent.com/Octille/oct-bot-updated/main/deploy/setup-ubuntu.sh | sh
```

Then **log out and back in**, so you can use `docker` without `sudo`. To check it worked, run `docker run --rm hello-world`, which should print "Hello from Docker!".

### 2. Get the code

```sh
git clone https://github.com/Octille/oct-bot-updated.git
cd oct-bot-updated
```

### 3. Create the `.env` file (the bot's secrets)

```sh
cp .env.example .env
nano .env
```

Fill these in. Save with `Ctrl+O`, `Enter`, and exit with `Ctrl+X`.

| Setting | Value |
|---|---|
| `token`, `CLIENT_ID` | From the Discord developer portal. Use the **test bot** for staging and the **real bot** only at the cutover. |
| `MONGODB_URI` | **Live:** your Atlas connection string. **Staging:** `mongodb://mongo:27017/octbot_staging?replicaSet=rs0` |
| `COMPOSE_PROFILES` | **Live:** leave it empty. **Staging:** `staging` |
| `LAVALINK_PASSWORD` | Any long random password, for example the output of `openssl rand -hex 24`. |
| `LAVALINK_PATCHED` | `true` to use the patched SoundCloud jar (step 4), otherwise `false`. |
| `OWNER_ID`, `ERROR_LOG_CHANNEL_ID`, `SPOTIFY_*` | Same as on your laptop. |
| `OWNER_GUILD_ID` | Your own server's ID. `/eco` (owner tools) is registered there only. |
| `BACKUP_BUCKET` | The Cloud Storage bucket for offsite backups (see "Offsite backups"). Empty = backups stay on the VM only. |
| `YOUTUBE_REFRESH_TOKEN` | The YouTube sign-in of a **throwaway** Google account (see "YouTube sign-in"). Leave empty the first time. |
| `SPOTIFY_MARKET` | Country for Spotify search results. Default `CA`. |

Leave these out on the server:
- `MONGODB_DEV_URI`
- `ALLOW_LIVE_DB`
- `MONGODB_SRV` (use `MONGODB_URI`)
- `ANTI_ALT_*` (test bot only)

Docker sets `NODE_ENV=production` by itself.

The `.env` holds passwords. Never commit it or paste it anywhere. `chmod 600 .env` makes it readable by you only.

### 4. (Optional) The patched SoundCloud Lavalink jar

The official Lavalink 4.2.2 can't play SoundCloud's new AAC streams (lavaplayer issue #204). Your patched build fixes that and also skips DRM-protected search results. It's 100 MB, so it isn't in git. Copy it from your laptop into `lavalink/` on the server:

```sh
# On your laptop (any provider):
scp "lavalink server/Lavalink-soundcloud-fix.jar" USER@SERVER_IP:oct-bot-updated/lavalink/
```

Google Cloud has an upload button for this; see Part 2, step 6. Then set `LAVALINK_PATCHED=true` in `.env`.

If the jar is missing, Lavalink logs a warning and uses the official build. Music still works for Bandcamp and links, but SoundCloud search won't. When an official Lavalink release includes the fix, follow PLAN.md §4 (Music): check that it also skips DRM results before you drop the patched jar.

### 5. Start it

```sh
docker compose up -d --build
docker compose ps            # all containers should say "running" (mongo: "healthy")
docker compose logs -f bot   # watch the bot start; Ctrl+C stops watching (the bot keeps running)
```

You should see `Connected to MongoDB` and `Logged in as …`. The first build takes a few minutes.

### 6. Register the slash commands

```sh
docker compose exec bot node dist/deploy-commands.js --guild     # test servers (instant)
docker compose exec bot node dist/deploy-commands.js --global    # real bot only, at the cutover (up to an hour to show up)
```

---

## Part 2: Google Cloud (Compute Engine)

### What to pick, and what it costs

- **Region:** `northamerica-northeast2` (Toronto), any zone (for example `northamerica-northeast2-a`).
- **Machine:** `e2-medium` (2 shared vCPUs, 4 GB RAM).
  - The bot uses about 250 MB of memory, Lavalink about 350–600 MB, and the staging Mongo about 300 MB, so this leaves plenty of room.
  - `e2-small` (2 GB) is too tight once music is playing.
- **Disk:** 20 GB "Balanced persistent disk", Ubuntu 24.04 LTS (x86/64).
- **Estimated cost:** about **$33–36 per month** in Toronto. These are approximate; the "Create VM" page shows the exact monthly estimate on the right, so check it there.

| Item | Approx. per month |
|---|---|
| e2-medium VM, running 24/7 | ~$27 |
| 20 GB balanced disk | ~$2 |
| Static external IP | ~$3.65 |
| Internet traffic (voice audio to Discord) | ~$1–4 |

- **Trial credit:** your $300 free trial started around **2026-11-22**. It lasts 90 days, so it ends around **2027-02-20**. Three months at ~$36 is about **$110**, well inside $300, with room for a second test VM if you ever need one.

### Steps you do yourself in the Google Cloud console

You have to do these in the browser. I can't do them for you.

**1. Set a budget alert first.** In the console, go to **Billing → Budgets & alerts → Create budget**.
- **Name:** `OctBot`.
- **Projects:** your project.
- **Amount:** `$50` per month, as a specified amount.
- **Alert thresholds:** 50%, 90% and 100%, with email alerts to you.

An alert only emails you; it doesn't stop anything. If you get the 90% email early in a month, something is wrong (for example a second VM left running).

**2. Turn on Compute Engine.** Go to **Compute Engine → VM instances**. If asked, click **Enable** and wait a minute.

**3. Reserve a static IP.** Go to **VPC network → IP addresses → Reserve external static IP address**.
- **Name:** `octbot-ip`.
- **Network Service Tier:** Premium.
- **Type:** Regional, region `northamerica-northeast2`.
- **Attached to:** None for now.

Write down the IP address. Atlas will need it at the cutover (see "Going live").

**4. Create the VM.** Click **Compute Engine → VM instances → Create instance**.
- **Name:** `octbot`. **Region:** `northamerica-northeast2`. **Zone:** any.
- **Machine configuration:** E2 → `e2-medium`.
- **OS and storage → Change:**
  - Ubuntu, Ubuntu 24.04 LTS (x86/64).
  - Balanced persistent disk, 20 GB.
  - Untick "Delete boot disk when instance is deleted", so your data survives an accidental delete.
- **Networking:**
  - Network interface → External IPv4 address → `octbot-ip` (the one you reserved).
  - Leave **Allow HTTP/HTTPS traffic unticked**. The bot needs no incoming traffic.
- **Data protection** (or Observability): leave the defaults.
- Click **Create**.

**5. Firewall.** You don't need to do anything. The default network only allows SSH (port 22) in, and that's all you need. Don't open port 2333 (Lavalink) or 27017 (Mongo) to the internet.

**6. Connect.** In the VM list, click **SSH** next to `octbot`. A terminal opens in your browser.
- Now follow **Part 1** in that window.
- To copy the patched jar over, use the **Upload file** button (the ⬆ icon at the top of the SSH window). It uploads to your home folder; then run `mv ~/Lavalink-soundcloud-fix.jar ~/oct-bot-updated/lavalink/`.
- To download a file (for example a backup), use **Download file** with the full path, such as `/home/YOU/oct-bot-updated/backups/octbot-20261201-040000.archive.gz`.

**7. Check reboots work (once).** Click **Stop**, then **Start** in the VM list. After a minute, SSH in and run `cd oct-bot-updated && docker compose ps`. Everything should be running again without you doing anything.

### When the free trial ends (around 2027-02-20, or when $300 is used up)

- Google **stops** the VM and keeps the disk for about 30 days. The bot goes offline; nothing is deleted straight away.
- **To keep the bot on Google Cloud:**
  - **Before** the end date, click **Activate full account** (top of the console) to turn on paid billing. The VM keeps running, and the bill is about $35 a month.
  - Keep the budget alert.
- **To move somewhere cheaper:** follow "Moving to a new host" below, *before* the trial ends.
- The always-free `e2-micro` is only in some US regions, and its 1 GB of RAM is too small for Lavalink.

---

## Staging: running against a COPY of the data (Phase 7c)

Use this to test the real migrated data on the server without touching the live database. It uses the **test bot's** token.

**On your laptop**, make a migrated copy and package it:

```sh
cd ~/Documents/Projects/oct-bot-updated/bot
sh scripts/copy-live-db.sh                    # fresh read-only copy of live -> local octbot_v2copy (+ a backup)
npm run migrate -- --uri "mongodb://localhost:27017/octbot_v2copy?directConnection=true"   # writes to the LOCAL copy only
docker exec octbot-mongo mongodump --db octbot_v2copy --archive --gzip > ~/octbot-backups/staging.archive.gz
```

**On the server**, with `.env` set for staging (`COMPOSE_PROFILES=staging`, the staging `MONGODB_URI`, and the test bot's `token`/`CLIENT_ID`):

```sh
mkdir -p ~/oct-bot-updated/backups
# Upload staging.archive.gz (Google Cloud: "Upload file", then:)
mv ~/staging.archive.gz ~/oct-bot-updated/backups/
cd ~/oct-bot-updated
docker compose up -d mongo              # starts the staging database
docker compose exec mongo mongorestore --archive=/backups/staging.archive.gz --gzip --drop \
  --nsFrom 'octbot_v2copy.*' --nsTo 'octbot_staging.*'
docker compose up -d --build            # starts the bot, Lavalink and backups
docker compose exec bot node dist/deploy-commands.js --guild
```

**Stop the test bot on your laptop first** (the golden rule). Then try it in your test server:
- A veteran's `/balance`: the badge shows, and the balance is under ₪500k.
- `/play` something on SoundCloud.
- `/eco stats`.
- Reboot the VM once, and check everything comes back.

---

## Everyday tasks

All of these run inside `~/oct-bot-updated` on the server.

| Task | Command |
|---|---|
| See what's running | `docker compose ps` |
| Follow the bot's logs | `docker compose logs -f bot`. Use `lavalink` or `backup` for the others; `--since 1h` limits how far back. |
| Restart the bot | `docker compose restart bot` |
| Update to the latest code | `sh deploy/update.sh` (git pull, rebuild, restart; about a minute offline) |
| Stop everything | `docker compose down` (data and backups stay) |
| List backups | `ls -lh backups/` |
| Make a backup now | `docker compose exec backup sh -c 'mongodump --uri "$MONGODB_URI" --archive=/backups/manual-$(date +%Y%m%d).archive.gz --gzip'` |
| Disk space | `df -h /`. Clear old images with `docker system prune -f`. |

Logs are capped at 50 MB per container, so they can't fill the disk.

Atlas's free tier (M0) makes **no backups of its own**, so these files are the only ones. They're also copied to Cloud Storage (next section). Once a month or so, download the newest one to your laptop as well (Google Cloud: SSH window → **Download file**): the bucket is in the same Google account as the VM, so if that account's billing ever lapses, both go.

**Restoring a backup:** this overwrites data, so check which file and which database first.

```sh
docker compose exec backup sh -c 'mongorestore --uri "$MONGODB_URI" --archive=/backups/FILE.archive.gz --gzip --drop'
```

### Offsite backups (Cloud Storage)

The VM's disk goes if the VM is deleted or the free trial lapses, so every backup is also copied to a bucket. Set this up once, in the Google Cloud console:

1. **Create the bucket:** **Cloud Storage → Buckets → Create**.
   - **Name:** something unique, for example `octbot-backups-<your initials>`. Write it down.
   - **Location type:** Region, `northamerica-northeast2` (same as the VM).
   - **Storage class:** Standard. **Access control:** Uniform, and keep **Prevent public access** on.
   - Click **Create**.
2. **Delete copies after 30 days:** open the bucket → **Lifecycle → Add a rule** → **Delete object**, condition **Age: 30 days** → **Create**.
3. **Let the VM write to it.** A new VM can only *read* Cloud Storage by default.
   - In **Compute Engine → VM instances**, click **Stop** on `octbot` (the bot goes offline for a minute).
   - Click **Edit**. Under **API and identity management → Cloud API access scopes**, choose **Set access for each API** and set **Storage** to **Read Write**. Click **Save**, then **Start**.
4. **On the VM**, add `BACKUP_BUCKET=<bucket name>` to `.env`, then run `docker compose up -d`.
5. **Check it:** `docker compose logs offsite` should say `in sync` within a minute, and the bucket shows a `backups/` folder with your files. If it says `FAILED`, recheck step 3 and the bucket name.

Storage costs a few cents a month (each backup is small).

**Restoring from the bucket** (for example on a new VM, after "Moving to a new host" steps 1–4):

```sh
cd ~/oct-bot-updated && mkdir -p backups
gcloud storage ls gs://BUCKET/backups/                          # pick the newest file
gcloud storage cp gs://BUCKET/backups/FILE.archive.gz backups/
docker compose run --rm --entrypoint sh backup -c 'mongorestore --uri "$MONGODB_URI" --archive=/backups/FILE.archive.gz --gzip --drop'
```

`gcloud` is preinstalled on Google Cloud's Ubuntu images. Without it (another host, or your laptop), download the file from the bucket in the console (**Cloud Storage → your bucket → backups → the file → Download**), upload it to the server's `backups/`, and run the last line.

---

### YouTube sign-in (throwaway Google account)

Songs play from YouTube Music behind the scenes; SoundCloud is the backup. YouTube often blocks servers in data centres (like Google Cloud) unless the server is signed in, so Lavalink signs in as a Google account.

> **Use a brand-new throwaway Google account, never your personal one.** YouTube can suspend accounts used this way. Don't add a payment method or link it to anything you care about.

**Set it up once** (about 5 minutes):

1. **Create the account.**
   - In a private/incognito window, create a new Google account at accounts.google.com, for example `octbot.music.yourname@gmail.com`.
   - Open youtube.com with it once and accept anything it asks.
2. **Start the sign-in on the VM.**
   - In `.env`, make sure `YOUTUBE_ENABLED=true` and `YOUTUBE_OAUTH=true`, and that `YOUTUBE_REFRESH_TOKEN=` is empty.
   - Then run:
   ```sh
   docker compose up -d lavalink
   docker compose logs -f lavalink | grep -i oauth
   ```
   After a few seconds you'll see a line like: `OAUTH INTEGRATION: To give youtube-source access to your account, go to https://www.google.com/device and enter code XXX-XXX-XXX`.
3. **Approve it.**
   - In the private window, signed in **only** to the throwaway account, open **google.com/device** and type the code.
   - Pick the throwaway account and allow access. It shows up as a TV app.
   - If the log says `The device token has expired`, you took too long. Run `docker compose restart lavalink` for a new code.
4. **Copy the token.**
   - Within a few seconds the log prints `Token retrieved successfully` with a refresh token, a long text starting `1//`. Press `Ctrl+C` to stop watching.
   - Copy the token into `.env` as `YOUTUBE_REFRESH_TOKEN=1//...`.
5. **Apply it.**
   - Run `docker compose up -d lavalink`. The log should no longer ask for a code.
   - Play a song to check.
6. **Keep the token private.** It's the account's key. Don't paste the Lavalink log anywhere while it contains the token, and that includes chats with Claude. If it ever leaks: with the throwaway account, open myaccount.google.com → **Security → Your connections to third-party apps & services**, remove the TV app's access, and redo steps 2–5.

**When YouTube breaks things.** You'll notice it as "YouTube blocked" in your error-log channel, or songs only coming from SoundCloud. Music keeps working through SoundCloud while you fix it; the bot already skips YouTube for 15 minutes at a time. Fix it in this order:

1. **Update the plugin and the cipher.** YouTube changes often, and most breakages are fixed upstream within a few days.
   - The plugin is pinned to a snapshot build (a commit), because release 1.18.2 lacks the fix for "The page needs to be reloaded".
   - Check github.com/lavalink-devs/youtube-source: the newest release, or the newest commit on `main` if the fix isn't released yet.
   - Change the `youtube-plugin` line in `lavalink/application.yml`: a version with `snapshot: false`, or a commit hash with `snapshot: true` (or ask Claude to). Commit it.
   - Then on the VM: `sh deploy/update.sh && docker compose pull yt-cipher && docker compose up -d --force-recreate lavalink yt-cipher`.
2. **Token expired or removed:** the log talks about the refresh token or asks for a new code. Empty `YOUTUBE_REFRESH_TOKEN` and redo steps 2–5.
3. **Account suspended:** create a new throwaway account and redo steps 1–5.
4. **Signature or "cipher" errors in the log:** YouTube changed its player code. The `yt-cipher` container handles that; get its newest image with `docker compose pull yt-cipher && docker compose up -d yt-cipher`. Its log is `docker compose logs yt-cipher`.
5. **Turn YouTube off:** set `YOUTUBE_ENABLED=false` in `.env` and run `docker compose up -d lavalink`. The bot then uses SoundCloud only, with nothing else to change.

## Website (octbot.xyz)

- **What it is:** the site lives in its own repo, [Octille/octbot-website](https://github.com/Octille/octbot-website).
  - Every push to its `main` builds `ghcr.io/octille/octbot-website:latest` and `:sha-<commit>`.
  - The package is public, so the VM pulls it without logging in.
- **Update:** `sh deploy/update-website.sh`.
- **Roll back:** `sh deploy/update-website.sh sha-<commit>`, using a commit from the website repo.
- **DNS (Namecheap):**
  - `A @ → 34.0.43.199`
  - `CNAME www → octbot.xyz`
  - Caddy gets the certificates once these resolve.

## Web dashboard (octbot.xyz/dashboard)

- **What it is:** the website signs people in with Discord and asks the bot's private API (`bot:8094`, services/dashboardApi.ts) for what to show.
  - The API is only on the private `web` network (Caddy, website, bot). The port is never published, and Caddy never routes to it.
  - Requests are signed with `DASHBOARD_API_SECRET`.
- **Off until:** `website.env` exists and the bot's `.env` has `DASHBOARD_API_SECRET`. Without them, `/dashboard` shows "coming soon".
- **Discord Developer Portal** (the real app → OAuth2):
  - Redirects: `https://octbot.xyz/api/auth/callback`.
  - Reset Secret for the client secret. Don't enable Public Client.
- **`~/oct-bot-updated/website.env`** (never committed; `chmod 600`):

```
SITE_URL=https://octbot.xyz
DISCORD_CLIENT_ID=741776473613926490
DISCORD_CLIENT_SECRET=<from the portal>
DASHBOARD_API_URL=http://bot:8094
DASHBOARD_API_SECRET=<the same value as in .env>
# While testing: only these Discord user IDs can sign in (comma-separated). Remove the line to open it to everyone.
DASHBOARD_ALLOWED_USERS=460509056487129090
```

- **The shared secret:** made once with `openssl rand -hex 32`, then pasted into both files.
- **After changing either file:** run `docker compose up -d`, never `restart`.
- **Check the API is private:** `curl -m 5 http://34.0.43.199:8094` from a laptop must fail.

## Music through restarts

Music carries on when the bot restarts (a deploy, a crash, `docker compose up -d --force-recreate bot`):

- **Lavalink session resuming:** every Lavalink session is set to keep its players for 120 seconds after the bot disconnects, and the session ID is saved (`player_snapshots`, `_id: lavalink-session`). The new bot process connects with it, Lavalink hands back its players, and each is rebuilt around the song still playing, then rejoins voice with the new Discord session (a short gap while voice reconnects).
- **Snapshots** (`player_snapshots`, one per server): the queue, recently played, who added each song (IDs), volume, loop, the voice and text channel, the panel message and karaoke. Saved a couple of seconds after each change, every 15 s while playing (the panel refresh) and on shutdown. Deleted when the music stops or the bot leaves; MongoDB drops any left over an hour after its last save. TTS mode isn't saved.
- **Lavalink restarted** (or the session couldn't resume): each player is rebuilt from its snapshot and the song plays again from where it was. Only where people are still in the voice channel; otherwise the snapshot is dropped.
- **Shutdown:** SIGTERM saves every player and exits without tearing them down (no "Played" panels, voice statuses kept). `stop_grace_period: 30s` in docker-compose gives it time. `SHUTDOWN_CLEAN_CLOSE=false` in `.env` exits without closing the Discord connection cleanly (the bot may not leave voice at all); it's off by default until it's been tested for a ghost bot in the channel, doubled audio or a stuck voice status.
- **Deploys:** bot-only deploys don't wait for "nobody playing" any more. Lavalink restarts (application.yml, plugins) still wait.

## Hosting and billing

- **The VM** (`octbot`, e2-medium, zone northamerica-northeast2-a, static IP `octbot-ip` 34.0.43.199) has been **standard (on-demand)** since 2026-12-04, with automatic restart and live migration. Until then it was a **Spot** VM: Google reclaimed it on 2026-12-04 at 17:28 UTC and everything was down for 6.5 h, since Spot VMs don't restart on their own.
  - Switching Spot → standard needs the VM stopped, and `gcloud compute instances set-scheduling` can't clear the Spot-only fields, so use the API: `POST …/instances/octbot/setScheduling` with `{"preemptible":false,"provisioningModel":"STANDARD","onHostMaintenance":"MIGRATE","automaticRestart":true,"preemptionNoticeDuration":null,"instanceTerminationAction":null}`.
  - Don't `docker compose stop bot` before stopping the VM: a stopped container stays stopped after the reboot (`unless-stopped`). Stopping the VM already shuts the bot down cleanly (it saves the music, `stop_grace_period: 30s`).
- **Free trial ends 2027-02-21; everything stops then unless migrated. Plan the move to Oracle Always Free or OVH VPS-2 by early February.** About CA$45-50 a month on the standard VM; CA$417 credit was left on 2026-12-04.
- **Alerts:** a budget at CA$10 / 25 / 50 of actual spend (emails the billing account's admins); Cloud Monitoring uptime checks on `https://api.octbot.xyz/health` and `https://octbot.xyz` every 5 minutes, alert "OctBot is down" after two failures in a row, emailing octbotdiscord@gmail.com.
- **Reboots:** every container has `restart: unless-stopped` and Docker starts on boot, so a reboot brings everything back by itself; music comes back from its snapshots.

## Spotify playlists

Spotify's official Web API won't let our app read other people's playlists (401/403), and its embed page lists only the first 100 songs. So:

- The bot reads the embed page first (fast) and starts playing. When it has 100 songs, the rest comes in the background through Lavalink: LavaSrc's `preferPartnerApi` (Spotify's web-player API) with an anonymous token from the **spotify-tokener** container (`customTokenEndpoint`, headless Chrome, `mem_limit: 512m`, only Lavalink can reach it). The music channel gets "Added N more songs", or the 100-song note when it failed.
- **Kill switch:** `SPOTIFY_FULL_PLAYLISTS=false` in `.env`, then `docker compose up -d --force-recreate bot`: back to the 100 only. To also stop Lavalink using the partner API, remove `preferPartnerApi` and `customTokenEndpoint` from `lavalink/application.yml` and restart Lavalink (when nothing is playing).
- No account or cookie (no `sp_dc`). Spotify's terms don't allow this endpoint; it can break whenever Spotify changes its site. Tested 2026-12-04: LavaSrc 4.8.3's built-in anonymous token fails ("No secret found"), the tokener works.

## Data requests

The Privacy Policy promises these within 30 days of an email to support@octbot.xyz.

- **A user asks for deletion:** delete their profile, logs and server levels, as before. Also anonymise their settings-history rows; servers keep the change, but the name becomes "Deleted user":
  `docker compose exec -T bot node dist/tools/settings-history.js user <user id>`
- **A server owner asks for deletion:** delete the server's settings and records, as before. Also delete its settings history:
  `docker compose exec -T bot node dist/tools/settings-history.js server <server id>`
- **Karaoke XP records** (`karaoke_rewards`: server ID, user ID, UTC day, count; each deletes itself when its day ends). For a user's deletion request, or with their data on request:
  `docker compose exec -T bot node dist/tools/karaoke-rewards.js delete user <user id>` / `… export user <user id>`
  For a server's deletion: `… delete server <server id>`

## Memory

The VM has 4 GB, so a few limits keep one container's spike from taking the bot down:

- **Container caps:** Lavalink 1 GB (its heap is `-Xmx512m` by default), yt-cipher 384 MB, tts-engine 768 MB and the website 256 MB. The bot itself is uncapped.
- **Swap:** 2 GB, with `vm.swappiness=10`, so a spike slows things down instead of killing a container.
  - New servers get it from `deploy/setup-ubuntu.sh`.
  - On an existing server, run once:

```sh
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
echo 'vm.swappiness=10' | sudo tee /etc/sysctl.d/99-octbot-swap.conf && sudo sysctl -p /etc/sysctl.d/99-octbot-swap.conf
```

Check with `free -m` and `docker stats --no-stream`.

## Monitoring

- **Docker health check:** `docker compose ps` shows the bot as `healthy` while it's connected to Discord, and `unhealthy` after about 2 minutes without a connection (`/health` on the internal port 8091).
- **Alerts in Discord:** set `ALERT_WEBHOOK_URL` in `.env` to a Discord webhook (in a private channel: Channel settings → Integrations → Webhooks → New Webhook → Copy URL), then run `docker compose up -d`. The bot posts there when:
  - it has been disconnected from Discord for 2+ minutes, and again when it's back;
  - it fails to start;
  - it starts 3 times within 15 minutes (a crash loop: Docker keeps restarting it).
- **External uptime check (free):** these catch a dead VM, which the bot can't report itself.
  - [UptimeRobot](https://uptimerobot.com) (free plan, 5-minute checks): **New monitor → HTTP(s)**, URL `https://api.octbot.xyz/health`. It answers `ok` while the bot is connected to Discord, and `down` (503) when it isn't.
  - Add an alert contact: email, or the Discord webhook through UptimeRobot's Discord integration.
  - [Better Stack](https://betterstack.com/uptime) works the same way.

## Going live (Phase 7d, the cutover, done together)

The old bot has been offline for years, so this is a relaunch, not a live switch. **[You]** = in a browser or on the VM; **[Me]** = Claude, from the laptop.

**Before**
1. **[You] Developer portal (real bot):**
   - Reset the token. That also cuts off any forgotten old copy. **Skipped (owner's decision, 2026-12-02).** The steps stay here in case it's done later.
   - Check the bot is still verified. OctBot needs **no privileged intents**: you can switch Presence, Server Members and Message Content off under **Bot → Privileged Gateway Intents**.
   - **Blocking:** replace `CONTACT_EMAIL` and `LAUNCH_DATE` in `docs/PRIVACY.md` and `docs/TERMS.md`, push, then paste their GitHub links into **General Information → Terms of Service URL / Privacy Policy URL**. Don't paste them before the placeholders are gone.
2. **[You] Atlas → Network Access:** add the laptop's IP as a **temporary** entry (6 hours). The backup, the migration and the icon sync run from the laptop.
3. **[Me] Back up live:** `sh scripts/copy-live-db.sh`. That writes `~/octbot-backups/live-….archive.gz` and its `.collections.txt`. **[You]** Upload **both** files to the VM's `backups/`, so a rollback still works once only the VM can reach Atlas.
4. **[Me] Dry run on live:** `npm run migrate -- --uri "<atlas uri>" --live --dry-run`. The numbers should match the copy (445 / 64 / 23).

**Setup**
5. **[Me] Icons on the real bot:**
   - Pass the new token for this one command only: `token=… CLIENT_ID=… npx tsx scripts/icons/sync.ts --force --dry-run`.
   - Then run it again without `--dry-run`.
   - This also uploads the Veteran badges. It must happen before v3 starts.
6. **[You] VM `.env`:**
   - The real bot's `token` and `CLIENT_ID`.
   - The Atlas `MONGODB_URI`, with the same database name as the laptop's `MONGODB_SRV`.
   - `OWNER_GUILD_ID` = your server.
   - `COMPOSE_PROFILES=` (empty), and no `ANTI_ALT_*`.
   - `LAVALINK_PATCHED=true`, with the jar in `lavalink/`.
   - `LAUNCH_DATE` = the cutover day, and `SEASON_1_START` = 14 days later at `T00:00:00Z`.
   - `BACKUP_BUCKET`.

**Launch**
7. **[Me] Migrate live:** `npm run migrate -- --uri "<atlas uri>" --live --i-have-a-backup`.
8. **[You] Atlas:** add the VM's static IP (`octbot-ip`).
9. **[You] On the VM:**
   ```sh
   docker compose down && docker compose up -d --build
   docker compose exec bot node dist/deploy-commands.js --global   # /eco goes to OWNER_GUILD_ID only
   ```
10. **[You] Check:**
    - The bot is online and `docker compose logs bot` says `Logged in`.
    - `/menu` works, and your first command shows the welcome-back message.
    - `/eco stats` and `/play` work.
11. **[You] Lock it down:**
    - Remove the laptop's IP and any `0.0.0.0/0` entry from Atlas.
    - **Change the Atlas database user's password**, then update `MONGODB_URI` on the VM and `MONGODB_SRV` on the laptop, and run `docker compose up -d`. **Skipped (owner's decision, 2026-12-02).** The steps stay here in case it's done later.
    - Remove the staging database with `docker compose rm -sf mongo`.

**Rollback** (stop v3, put the backup back)
- **On the VM:** run `sh deploy/rollback.sh backups/live-….archive.gz`. It stops the bot, restores the backup, and drops every collection that wasn't in live at backup time.
- Then, from the laptop if you want: `npm run deploy:global -- --clear` (with the real token, as in step 5), so the slash commands don't hang.
- **When it's safe:** until players start using v3, roughly the first day. After that, a rollback wipes their v3 progress, so fix forward instead (patch, then `sh deploy/update.sh`, or the `/eco` tools). The migration never changes the v2 collections.

**First 24 hours**
- `/eco stats`: coins created vs destroyed, and the gambling house edge.
- The error-log channel: errors, and the `server left` / `server joined` lines.
- Atlas storage (M0 is 512 MB).
- `docker compose logs backup offsite`: a backup after 04:00 UTC, then `in sync`.

---

## Moving to a new host

Do these in order. Everything stays on the old host until the new one is proven.

1. **Set up the new server** with Part 1 (Docker, `git clone`). Don't start the bot yet.
2. **Copy `.env`** from the old server to the new one, privately (download/upload or `scp`, never chat or email). Then run `chmod 600 .env`.
3. **Copy the patched jar** into `lavalink/` if `LAVALINK_PATCHED=true`.
4. **Atlas IP allowlist:** add the **new** server's IP in Atlas → Network Access. Keep the old one for now.
5. **Firewall:** incoming SSH only. Don't open Lavalink (2333) or Mongo (27017) ports. On a plain Ubuntu host you can run `sudo ufw allow OpenSSH && sudo ufw enable`.
6. **Backups:** make a fresh backup on the old host and download it, so you have a copy that's on neither server.
7. **Start new, then stop old:** the golden rule says never two copies on one token, so the switch needs a moment of downtime.
   1. On the new server, run `docker compose build` (this builds without starting anything).
   2. On the old server, run `docker compose down`.
   3. On the new server, run `docker compose up -d` and watch `docker compose logs -f bot` until it says `Logged in`.
   4. Try a few commands, including music.
8. **Clean up the old host** a few days later: remove its IP from Atlas Network Access, download any backups you want, then delete the server. On Google Cloud, also release the static IP; a reserved IP that's no longer attached still costs money.

---

## Troubleshooting

| Problem | Likely cause |
|---|---|
| Logs say `MongoServerSelectionError` or the connection times out | The server's IP isn't in Atlas Network Access, or `MONGODB_URI` is wrong. |
| `Invalid environment: …` | A required `.env` value is missing (`token`, `CLIENT_ID`, `MONGODB_URI`). |
| Music: "Song search is temporarily unavailable" | The official Lavalink is running. Copy the patched jar over and set `LAVALINK_PATCHED=true`, then run `docker compose up -d lavalink`. |
| "YouTube blocked" in the error-log channel | YouTube is refusing the server. Music falls back to SoundCloud by itself; see "YouTube sign-in" → "When YouTube breaks things". |
| Commands answer twice | Two copies of the bot are running on one token. Stop one. |
| Slash commands missing | Run the `deploy-commands` step. Global commands take up to an hour. |
| `docker: permission denied` | Log out and back in after the setup script. |
