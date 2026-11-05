#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Usage: add-account.sh <contact-email> [id]
# Creates an account. The id is generated (a + 6 hex) unless given.
# Default limits: 5 users, 20 profiles (stored on the account row), 150 qps shared.
set -e
CONTACT=${1:?usage: add-account.sh <contact-email> [id]}
ID=${2:-}
A=/opt/nxd/dns/data/accounts.lua
RE='^[^[:space:]"\\]+@[^[:space:]"\\]+$'
[[ "$CONTACT" =~ $RE ]] || { echo "contact must be an email address" >&2; exit 1; }
if [ ! -f "$A" ]; then
  printf 'return {\n}\n' > "$A"
  chmod 640 "$A"
fi
if [ -z "$ID" ]; then
  while :; do
    ID=a$(od -An -N3 -tx1 /dev/urandom | tr -d ' \n')
    grep -q "id=\"$ID\"" "$A" || break
  done
fi
[[ "$ID" =~ ^[a-z][a-z0-9]{1,15}$ ]] || { echo "invalid id: use a-z and 0-9, 2-16 chars" >&2; exit 1; }
if grep -q "id=\"$ID\"" "$A"; then
  echo "account already exists: $ID" >&2; exit 1
fi
if grep -q "contact=\"$CONTACT\"" "$A"; then
  echo "contact already has an account" >&2; exit 1
fi
sed -i '$d' "$A"
printf '{ id="%s", contact="%s", max_users=5, max_profiles=20 },\n}\n' "$ID" "$CONTACT" >> "$A"
echo "account created: $ID"
/usr/local/sbin/rate-limit.sh "@$ID" 150 >/dev/null

