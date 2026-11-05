#!/bin/bash
# shellcheck disable=SC2034  # LEVEL, PROF and ACCT are read by own_list (own-domains.inc)
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Usage: show-domains.sh <user> [profile|all] | @<account>
# Lists the own allowed and blocked domains of a profile, a user (all) or an account.
# With only <user>, shows every level that affects the user: user, each profile and account.
set -e
. /opt/nxd/dns/scripts/lib/own-domains.inc
USAGE="usage: show-domains <user> [profile|all]  or  @<account>"

# show <title>: prints the current level's rules under a title
show() {
  local l
  l=$(own_list)
  echo "$1 · $(echo "$l" | grep -c . || true)"
  if [ -n "$l" ]; then echo "$l" | sed 's/^/  /'; else echo "  none"; fi
}

if [ $# -eq 1 ] && [[ "$1" != @* ]]; then
  USR=$(resolve_user "$1") || exit 1
  ROWS=$(grep "user=\"$USR\"" "$OWN_USERS" || true)
  [ -n "$ROWS" ] || { echo "user not found: $USR" >&2; exit 1; }
  ACCT=$(echo "$ROWS" | grep -oP 'acct="\K[^"]+' | head -n1)
  echo "own domains · $USR"
  LEVEL=user; show "user (all profiles)"
  for PROF in $(echo "$ROWS" | grep -oP 'profile="\K[^"]+'); do
    LEVEL=profile; show "profile $PROF"
  done
  LEVEL=account; show "account @$ACCT"
  exit 0
fi

own_args "$USAGE" "$@" || exit 1
[ "$OWN_HAS_DOMAIN" = 0 ] || { echo "$USAGE" >&2; exit 1; }
show "own domains · $LABEL"
