#!/usr/bin/env bash
# Back up slots.db and keep the last 14 backups.
set -euo pipefail
cd "$(dirname "$0")/.."
node deploy/backup.js
# Delete backups older than 14 days
find backups -maxdepth 1 -name 'slots-*.db' -type f -mtime +14 -delete
