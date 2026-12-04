#!/bin/sh
# Updates octbot.xyz to the newest image from the website repo's CI, or to a given build (to roll back).
#   sh deploy/update-website.sh                latest
#   sh deploy/update-website.sh sha-<commit>   a specific build
set -eu
cd "$(dirname "$0")/.."
# One deploy at a time (bot or website): both scripts share this lock, so a second one waits
# instead of recreating the same containers at the same moment (it once took the website down)
exec 9>/tmp/octbot-deploy.lock
if ! flock -n 9; then
  echo "Another deploy (bot or website) is running: waiting for it..."
  flock -w 900 9 || { echo "Still running after 15 minutes: not deploying." >&2; exit 1; }
fi
export WEBSITE_TAG="${1:-latest}"
docker compose pull website
docker compose up -d website
docker image prune -f >/dev/null
docker compose ps website
echo "Website on ${WEBSITE_TAG}."
