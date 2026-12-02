#!/bin/sh
# Updates octbot.xyz to the newest image from the website repo's CI, or to a given build (to roll back).
#   sh deploy/update-website.sh                latest
#   sh deploy/update-website.sh sha-<commit>   a specific build
set -eu
cd "$(dirname "$0")/.."
export WEBSITE_TAG="${1:-latest}"
docker compose pull website
docker compose up -d website
docker image prune -f >/dev/null
docker compose ps website
echo "Website on ${WEBSITE_TAG}."
