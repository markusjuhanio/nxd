#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Usage: del-domain.sh <user> <profile|all> <domain> | @<account> <domain>
# Removes the level's own allow and deny for the domain (same form as when added: name or *.name).
set -e
. /opt/nxd/dns/scripts/lib/own-domains.inc
USAGE="usage: del-domain <user> <profile|all> <domain>  or  @<account> <domain>"
own_args "$USAGE" "$@" || exit 1
[ "$OWN_HAS_DOMAIN" = 1 ] || { echo "$USAGE" >&2; exit 1; }
own_del || { echo "no own rule for $OWN_ARG at $LABEL (see show-domains)" >&2; exit 1; }
pihole reloadlists >/dev/null
echo "removed: $OWN_ARG from $LABEL"
