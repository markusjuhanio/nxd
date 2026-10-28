#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Reset the 7-day counters in check/details. Logs are NOT deleted.
set -euo pipefail
date +%s > /etc/check-reset
echo "Counters reset: $(date '+%F %T')"

