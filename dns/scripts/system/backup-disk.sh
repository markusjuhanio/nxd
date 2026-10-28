#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
set -euo pipefail
MNT=/mnt/backup
mountpoint -q "$MNT" || mount "$MNT"
trap 'umount "$MNT"' EXIT
/opt/nxd/dns/scripts/system/backup-infra.sh auto
mkdir -p "$MNT/admin-audit"
rsync -a --delete /var/lib/admin-audit/ "$MNT/admin-audit/"
find "$MNT/infra" -name 'infra-backup-*.tgz.age' -mtime +7 -delete
df -h "$MNT" | tail -n 1
LAST=$(ls -1 "$MNT"/infra/infra-backup-*.tgz.age | tail -n 1)
{
  echo "TS=$(date +%s)"
  echo "SIZE=$(stat -c %s "$LAST")"
  echo "COUNT=$(ls -1 "$MNT"/infra/infra-backup-*.tgz.age | wc -l)"
  echo "FREE=$(df -h --output=avail "$MNT" | tail -n 1 | tr -d ' ')"
} > /var/lib/admin-audit/backup.status
