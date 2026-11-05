#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Keep at most 24h of DNS query data in logs.

# Caddy rolls access.log every hour (roll_interval 1h in the Caddyfile), so the open file is never
# shortened here: shrinking it while Caddy writes left a NUL-filled hole (2026-11-04).
# Rotated Caddy logs: file time is the newest entry, so older than 24h means all of it.
find /var/log/caddy -name 'access-*.log.gz' -mmin +1440 -delete

# log2ram disk copy: query logs stay in RAM only (log2ram writes them back at shutdown).
rm -f /var/hdd.log/caddy/access* /var/hdd.log/pihole/pihole.log*

