#!/bin/sh
# Updates the bot on the server: the latest main, rebuild, restart (about a minute of downtime).
#   sh deploy/update.sh
set -eu
cd "$(dirname "$0")/.."
# One deploy at a time (bot or website): both scripts share this lock, so a second one waits
# instead of recreating the same containers at the same moment (it once took the website down)
exec 9>/tmp/octbot-deploy.lock
if ! flock -n 9; then
  echo "Another deploy (bot or website) is running: waiting for it..."
  flock -w 900 9 || { echo "Still running after 15 minutes: not deploying." >&2; exit 1; }
fi
# Always main (releases are merged there), even if this checkout was on another branch
git fetch origin main
git checkout -q main
git merge --ff-only origin/main
docker compose up -d --build --remove-orphans
docker image prune -f >/dev/null
docker compose ps
echo "Updated. Follow the logs with: docker compose logs -f bot"
