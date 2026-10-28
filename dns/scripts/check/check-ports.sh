#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
. /usr/local/sbin/check-since.inc
journalctl _TRANSPORT=kernel --since "$SINCE_DATE" | grep 'UFW BLOCK' \
  | grep -vE 'SRC=(127\.|192\.168\.|10\.|fe80:|0000:0000:0000:0000:0000:0000:0000:0000)' \
  | grep -vE 'SPT=(80|443|853) ' \
  | grep -vE 'DPT=(80|443|853|51820) ' | grep -v 'PROTO=ICMP'
