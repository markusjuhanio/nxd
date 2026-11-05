#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Usage: del-account.sh <account>
# Deletes an account. Refuses if the account still has users.
set -e
ACCT=${1:?usage: del-account.sh <account>}
[[ "$ACCT" =~ ^[a-z0-9]+$ ]] || { echo "invalid name: $ACCT" >&2; exit 1; }
A=/opt/nxd/dns/data/accounts.lua
U=/opt/nxd/dns/data/users.lua
grep -q "id=\"$ACCT\"" "$A" 2>/dev/null || { echo "unknown account: $ACCT" >&2; exit 1; }
USERS=$(grep "acct=\"$ACCT\"" "$U" | grep -oP 'user="\K[^"]+' | sort -u | tr '\n' ' ' || true)
if [ -n "$USERS" ]; then
  echo "account $ACCT still has users: $USERS" >&2
  echo "delete them first with del-user." >&2
  exit 1
fi
read -r -p "delete account $ACCT? (y/n) " ANS
[[ "$ANS" =~ ^[yY]([eE][sS])?$ ]] || { echo "cancelled"; exit 1; }
sed -i "/id=\"$ACCT\"/d" "$A"
/usr/local/sbin/rate-limit.sh "@$ACCT" 0 >/dev/null
# account-level own domains (groups aa_/ad_)
. /opt/nxd/dns/scripts/lib/own-domains.inc
LEVEL=account
if own_has_groups; then own_drop && pihole reloadlists >/dev/null; fi
echo "account $ACCT deleted."

