# Resolves a user name to the full user id.
# Accepts the full id (e.g. a3f9c1_liisa) or just the name (liisa) when it is unique.
# Unknown names are returned unchanged, so the calling script reports "not found" itself.
# Usage: USR=$(resolve_user "$USR") || exit 1
resolve_user() {
  local arg=$1 file=/opt/nxd/dns/data/users.lua row u a m n
  [[ "$arg" =~ ^[a-z0-9_]+$ ]] || { echo "invalid name: $arg" >&2; return 1; }
  if grep -q "user=\"$arg\"" "$file"; then echo "$arg"; return 0; fi
  m=$(while read -r row; do
    u=$(echo "$row" | grep -oP 'user="\K[^"]+')
    a=$(echo "$row" | grep -oP 'acct="\K[^"]+')
    [ "$u" = "${a}_$arg" ] && echo "$u"
  done < <(grep 'user=' "$file") | sort -u)
  n=$(echo "$m" | grep -c . || true)
  if [ "$n" -eq 0 ]; then echo "$arg"; return 0; fi
  if [ "$n" -eq 1 ]; then echo "$m"; return 0; fi
  echo "Several users named $arg: $(echo $m). Use the full id." >&2
  return 1
}


# Rejects anything but lowercase letters and digits (profile and account names).
# Usage: valid_name "$PROF" || exit 1
valid_name() {
  [[ "$1" =~ ^[a-z0-9]+$ ]] || { echo "invalid name: $1" >&2; return 1; }
}
