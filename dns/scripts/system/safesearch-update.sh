#!/bin/bash
# resolves the safe-search targets used by the kids profile and writes them
# to data/safesearch.lua (dnsdist re-reads it without a restart)
set -e
OUT=/opt/nxd/dns/data/safesearch.lua
TARGETS="forcesafesearch.google.com strict.bing.com safe.duckduckgo.com restrict.youtube.com"
IPRE='^([0-9]{1,3}\.){3}[0-9]{1,3}$|^[0-9a-f]*:[0-9a-f:]+$'
TMP=$(mktemp /opt/nxd/dns/data/.safesearch.XXXXXX)
echo "return {" > "$TMP"
for T in $TARGETS; do
  IPS=$(for TYPE in A AAAA; do
    dig +short +time=3 +tries=2 -p 5335 @127.0.0.1 "$T" "$TYPE"
  done | grep -E "$IPRE" | paste -sd, - || true)
  if [ -z "$IPS" ]; then
    echo "failed to resolve $T, keeping the old file"
    rm -f "$TMP"
    exit 1
  fi
  echo "  [\"$T\"] = \"$IPS\"," >> "$TMP"
done
echo "}" >> "$TMP"
chmod 644 "$TMP"
mv "$TMP" "$OUT"
echo "wrote $OUT"
