# OctBot 3.0

## Project status

- Done: phases 1–6 (6b: role panels, misc commands, `/settings` dashboard; music panel redesign; welcome, autorole, tickets, invite filter and the prefix notice were removed before launch: no privileged intents).
- Phase 7: **7a done** (migration + on-demand import; dry run on a local copy matches 445/64/23), **7b done** (`/eco`, legacy reaction roles, prefix notice), **7c done** (Docker, staging on the Google Cloud VM). **7d done**: launched 2026-11-26 (v3.0.0 on `main`; the VM runs `main`). Later: Phase 8 (Premium), Phase 9 (Growth).
- TTS mode (`docs/TTS.md`): live since 2026-12-02 (Kokoro in the `tts-engine` container). Message Content isn't approved for the real bot yet, so only `/tts say` works there; the `tts` icon still needs syncing to the real bot.
- Key docs: `PLAN.md` (architecture, phase checklist §5, migration §6, Veteran set §9, Premium §10, Growth §12), `BALANCE.md` (economy numbers), `scripts/income-report.ts` and `scripts/balance-report.ts` (economy checks).

## Working style

- Keep reports short: what changed, what to test (max 8 bullets), open questions. No big tables unless asked.
- While working, run only the related tests; run the full suite once before pushing.
- Self-review money, exploit and migration risks; ask before spawning a reviewer subagent (it costs too many tokens).
- Read only the section of `PLAN.md` / `BALANCE.md` you need, not the whole file.
- Batch small fixes into one pass.

## Cross-repo requests

- Cross-repo requests: (1) append the request to ~/octbot/HANDOFF.md under the other repo's section, then (2) send the other session a direct message (the running sessions are 'TTS latency measurement and optimization' = bot, 'OctBot website architecture (2)' = website; check `claude agents` for the current names) saying 'New handoff item: <one line>'. If the message fails, just leave the handoff item and tell oct. The receiving agent handles it, marks it done in HANDOFF.md, and replies when finished. Anything that deploys, restarts services or changes .env still follows the usual rules (ask oct where those say to ask). Never edit the other repo directly.
- At the start of every task, read your own section of ~/octbot/HANDOFF.md and handle any open items. One Claude Code session per repo.

## Production VM

- Run VM commands from the laptop: `gcloud compute ssh sainigurkirat111@octbot --command "cd ~/oct-bot-updated && <command>"` (the SSH key passphrase is in the macOS keychain). Use `docker compose exec -T` (no TTY) for commands inside containers.
- **The VM is a standard (on-demand) e2-medium since 2026-12-04.** It was a Spot VM until then; Google reclaimed it on 2026-12-04 and the bot was down 6.5 h. Billing is on the free trial (ends 2027-02-21: see `docs/DEPLOY.md`, "Hosting and billing"). Uptime checks email octbotdiscord@gmail.com; budget alerts at CA$10/25/50.
- **Music through restarts** (`src/music/restore.ts`, `docs/DEPLOY.md` "Music through restarts"): bot-only deploys (`sh deploy/update.sh`) no longer wait for "nobody playing": the bot saves every player on shutdown and resumes them (Lavalink keeps playing for 120 s). Restarting **Lavalink** (application.yml or plugin changes) still waits until nothing is playing (Lavalink `/v4/stats` playingPlayers == 0); players then come back from their snapshots, with a short gap.
- **Deploy rule (oct, 2026-12-05):** no test-bot runs. Deploy straight to production (`sh deploy/update.sh`) once the full test suite passes. Exception: before any change that migrates or rewrites player data, first take a fresh database backup on the VM and tell oct its name, so it can be rolled back: `docker compose exec -T backup sh -c 'mongodump --uri "$MONGODB_URI" --archive=/backups/pre-<change>-$(date +%Y%m%d-%H%M).archive.gz --gzip'` (check it with `ls -lh backups/`).
- Allowed without asking: reading logs (`docker compose logs --since 30m bot`), `docker compose ps`, `sh deploy/update.sh` (always runs `main`), the global command deploy (`docker compose exec -T bot node dist/deploy-commands.js --global`), `docker compose up -d` after a pushed config change.
- **Caddy** (in docker-compose, config `deploy/Caddyfile`) already serves `api.octbot.xyz` with automatic https (Let's Encrypt; ports 80/443 open via firewall rule `allow-web`). Any site hosted on the VM (e.g. `octbot.xyz` and `www.octbot.xyz`) gets a site block in that same Caddyfile, never a second Caddy or another web server.
- After any `.env` change, always use `docker compose up -d` (add `--force-recreate bot` if only the bot reads it), never `docker compose restart`: a restart keeps the old environment, so new values aren't picked up.
- **Always ask first** before anything destructive: deleting volumes or backups, editing `.env`, restoring the database, `deploy/rollback.sh`, `docker compose down -v`, pruning volumes.
- **Skipped (owner's decision, 2026-12-02), don't bring up again:** changing the Atlas database password, resetting the bot token, and turning on 2FA for the bot's email. How to do the first two is still in `docs/DEPLOY.md` (Going live, steps 1 and 11).
- Never print or paste secrets from the VM (`.env`, the YouTube refresh token in Lavalink logs).

## Legal pages

- `docs/TERMS.md` and `docs/PRIVACY.md` are the source. Whenever either changes, update the public copy in `../oct-bot-legal` (github.com/Octille/oct-bot-legal, GitHub Pages from `main`): copy them to `TERMS_OF_SERVICE.md` / `PRIVACY_POLICY.md`, keep the Terms' link pointing at `PRIVACY_POLICY.md`, commit and push. Live at https://octille.github.io/oct-bot-legal/. Then add an item for the website in `~/octbot/HANDOFF.md` (see Cross-repo requests): run `npm run sync-legal` in the website repo (github.com/Octille/octbot-website), commit and push it, and deploy the website (`sh deploy/update-website.sh` on the VM) so octbot.xyz/privacy and /terms match.

