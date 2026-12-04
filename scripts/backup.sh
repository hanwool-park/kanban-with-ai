#!/bin/bash
# Copies the running app's database to backups/ in this project folder.
cd "$(dirname "$0")/.." || exit 1
mkdir -p backups
FILE="backups/kanvas-$(date +%Y%m%d-%H%M%S).db"
docker exec kanvas-studio python backup.py /app/data/backup.db || exit 1
docker cp kanvas-studio:/app/data/backup.db "$FILE" || exit 1
echo "Backup saved: $FILE"
