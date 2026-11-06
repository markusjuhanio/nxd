#!/bin/bash
. /opt/nxd/dns/config.env; export DOMAIN
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Builds and signs the iOS DoH profile for one dnsdist profile.
# Usage: update-profile.sh <user> <profile>
set -euo pipefail
umask 077

USR=${1:?usage: update-profile.sh <user> <profile>}
. /opt/nxd/dns/scripts/lib/resolve-user.inc
USR=$(resolve_user "$USR") || exit 1
PROF=${2:?usage: update-profile.sh <user> <profile>}
USERS=/opt/nxd/dns/data/users.lua
CERT=/var/lib/caddy/.local/share/caddy/certificates/acme-v02.api.letsencrypt.org-directory/$DOMAIN
STATEDIR=/opt/nxd/dns/data/profiles

ROW=$(grep "user=\"$USR\", profile=\"$PROF\"" "$USERS" || true)
[ -n "$ROW" ] || { echo "user $PROF not found in $USERS" >&2; exit 1; }
DOH_PATH=$(grep -oP 'path="/\K[^"]+' <<<"$ROW")
DL=$(grep -oP 'dl="\K[^"]+' <<<"$ROW")
[ -n "$DOH_PATH" ] && [ -n "$DL" ] || { echo "path or dl missing for $PROF" >&2; exit 1; }
ACCT=$(grep -oP 'acct="\K[^"]+' <<<"$ROW" || true)
ACCT=${ACCT:-unknown}

# Identifier and name shown in the iOS settings
ID="fi.nxd.dns.$ACCT.$USR.$PROF"
TITLE="nxd.fi – $(n=${USR#${ACCT}_}; echo ${n^}) ($([ "$PROF" = default ] && echo Recommended || echo ${PROF^}))"

# Persistent UUIDs per profile
mkdir -p "$STATEDIR"
STATE="$STATEDIR/$USR-$PROF.uuid"
if [ ! -s "$STATE" ]; then
  cat /proc/sys/kernel/random/uuid > "$STATE"
  cat /proc/sys/kernel/random/uuid >> "$STATE"
fi
U1=$(sed -n 1p "$STATE"); U2=$(sed -n 2p "$STATE")

# AllowFailover (iOS/macOS 26+): when the server is unreachable, the device may use the network's
# normal DNS (no filtering). Off for kids so the filter cannot drop out: the key is left out there,
# because an explicit false showed "yes" on iOS 26 while a missing key showed "no". Older versions ignore it.
if [ "$PROF" = kids ]; then FAILOVER=""; else FAILOVER="<key>AllowFailover</key><true/>"; fi

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

cat > "$TMP/profile.mobileconfig" <<EOF2
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>PayloadContent</key><array><dict>
<key>DNSSettings</key><dict>
<key>DNSProtocol</key><string>HTTPS</string>
<key>ServerURL</key><string>https://$DOMAIN/$DOH_PATH</string>
$FAILOVER
</dict>
<key>PayloadDisplayName</key><string>$TITLE</string>
<key>PayloadIdentifier</key><string>$ID.doh</string>
<key>PayloadType</key><string>com.apple.dnsSettings.managed</string>
<key>PayloadUUID</key><string>$U1</string>
<key>PayloadVersion</key><integer>1</integer>
</dict></array>
<key>PayloadDisplayName</key><string>$TITLE</string>
<key>PayloadDescription</key><string>DNS over HTTPS</string>
<key>PayloadIdentifier</key><string>$ID</string>
<key>PayloadType</key><string>Configuration</string>
<key>PayloadScope</key><string>System</string>
<key>PayloadUUID</key><string>$U2</string>
<key>PayloadVersion</key><integer>1</integer>
</dict></plist>
EOF2

openssl smime -sign -nodetach -outform der \
  -signer "$CERT/$DOMAIN.crt" \
  -inkey "$CERT/$DOMAIN.key" \
  -certfile "$CERT/$DOMAIN.crt" \
  -in "$TMP/profile.mobileconfig" \
  -out "$TMP/signed.mobileconfig"

OUTDIR="/srv/profile/$DL"
install -d -m 755 -o root -g root "$OUTDIR"
install -m 644 -o root -g root "$TMP/signed.mobileconfig" "$OUTDIR/nxd_doh.mobileconfig"
echo "profile updated for $PROF"
echo "certificate valid until: $(openssl x509 -in "$CERT/$DOMAIN.crt" -noout -enddate | cut -d= -f2)"

