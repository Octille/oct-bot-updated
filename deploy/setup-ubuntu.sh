#!/bin/sh
# One-time setup of a fresh Ubuntu server (22.04 or 24.04): Docker, Compose and git, started on boot.
#   curl -fsSL https://raw.githubusercontent.com/Octille/oct-bot-updated/main/deploy/setup-ubuntu.sh | sh
#   (or copy this file over and run: sh setup-ubuntu.sh)
set -eu
sudo apt-get update
sudo apt-get install -y ca-certificates curl git
curl -fsSL https://get.docker.com | sudo sh
sudo systemctl enable --now docker
sudo usermod -aG docker "$USER"
# 2 GB swap, so a memory spike slows things down instead of killing a container (survives reboots)
if ! swapon --show | grep -q /swapfile; then
  sudo fallocate -l 2G /swapfile
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile
  sudo swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
fi
echo 'vm.swappiness=10' | sudo tee /etc/sysctl.d/99-octbot-swap.conf
sudo sysctl -p /etc/sysctl.d/99-octbot-swap.conf
echo "Done. Log out and back in (so 'docker' works without sudo), then follow docs/DEPLOY.md."
