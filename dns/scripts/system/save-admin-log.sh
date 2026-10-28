#!/bin/bash
# Save SSH, sudo and login entries from journald to a longer-lived file
DIR=/var/lib/admin-audit
mkdir -p "$DIR"
journalctl --cursor-file="$DIR/cursor" -o short-iso \
  _SYSTEMD_UNIT=ssh.service + _COMM=sudo + _COMM=su + _COMM=login \
  >> "$DIR/auth.log"

