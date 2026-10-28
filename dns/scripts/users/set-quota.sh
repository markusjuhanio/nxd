#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Usage: set-quota.sh <account> <max-users> <max-profiles>
# Sets the user and profile limits of an account.
# Refuses if the account already uses more than the new limit.
set -e
ACCT=${1:?usage: set-quota.sh <account> <max-users> <max-profiles>}
MU=${2:?usage: set-quota.sh <account> <max-users> <max-profiles>}
MP=${3:?usage: set-quota.sh <account> <max-users> <max-profiles>}
A=/opt/nxd/dns/data/accounts.lua
U=/opt/nxd/dns/data/users.lua
[[ "$ACCT" =~ ^[a-z0-9]+$ ]] || { echo "account must be a-z0-9" >&2; exit 1; }
[[ "$MU" =~ ^[0-9]+$ && "$MP" =~ ^[0-9]+$ ]] || { echo "limits must be numbers" >&2; exit 1; }
[ "$MU" -ge 1 ] && [ "$MP" -ge 1 ] || { echo "limits must be at least 1" >&2; exit 1; }
grep -q "id=\"$ACCT\"" "$A" 2>/dev/null || { echo "unknown account: $ACCT" >&2; exit 1; }
NU=$(grep "acct=\"$ACCT\"" "$U" | grep -oP 'user="\K[^"]+' | sort -u | grep -c . || true)
NP=$(grep -c "acct=\"$ACCT\"" "$U" || true)
[ "$MU" -ge "$NU" ] || { echo "account uses $NU users, limit too low" >&2; exit 1; }
[ "$MP" -ge "$NP" ] || { echo "account uses $NP profiles, limit too low" >&2; exit 1; }
sed -i "/id=\"$ACCT\"/{s/max_users=[0-9]*/max_users=$MU/;s/max_profiles=[0-9]*/max_profiles=$MP/}" "$A"
echo "quota for $ACCT: $MU users, $MP profiles"

