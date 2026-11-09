DOHRE="($(grep -oE '/dns-[0-9a-f]+' /opt/nxd/dns/data/users.lua | paste -sd'|'))"
Q='AAABAAABAAAAAAAAB2V4YW1wbGUDY29tAAABAAE'
DOHCODE=$(curl -s -o /dev/null -m 5 -w '%{http_code}' --resolve $DOMAIN:443:127.0.0.1 "https://$DOMAIN/$DOH?dns=$Q")
[ "$DOHCODE" = 200 ] || WARN+=(doh-test)

DOTNAME=$(grep -oP 'sni="\K[^"]+' /opt/nxd/dns/data/users.lua | head -n1); DOTNAME=${DOTNAME:-test.$DOMAIN}
DOTR=$( (printf '\x00\x1d\x12\x34\x01\x00\x00\x01\x00\x00\x00\x00\x00\x00\x07example\x03com\x00\x00\x01\x00\x01'; sleep 2) | openssl s_client -connect 127.0.0.1:853 -servername "$DOTNAME" -brief 2>/dev/null | od -An -tx1 -N6 | tr -d ' \n')
if [[ $DOTR =~ ^[0-9a-f]{4}123481 ]]; then DOTTEST=OK; else DOTTEST=FAIL; WARN+=(dot-test); fi

DNSOK=$(dig +short +time=3 +tries=1 @127.0.0.1 example.com | head -n1)
[ -n "$DNSOK" ] || WARN+=(dns-test)
ADS=$(dig +short +time=3 +tries=1 @127.0.0.1 doubleclick.net | head -n1)
case "$ADS" in ""|0.0.0.0|::) ADBLOCK=blocked;; *) ADBLOCK="NOT blocked"; WARN+=(adblock);; esac
# DNSSEC: unbound must reject a deliberately broken name and mark a signed one as authenticated (ad)
BADSIG=$(dig +time=3 +tries=1 @127.0.0.1 -p 5335 dnssec-failed.org | grep -oP 'status: \K[A-Z]+')
GOODSIG=$(dig +dnssec +time=3 +tries=1 @127.0.0.1 -p 5335 isc.org | grep -c 'flags:.* ad[ ;]')
if [ "$BADSIG" = SERVFAIL ] && [ "$GOODSIG" -gt 0 ]; then DNSSEC=OK; else DNSSEC=FAIL; WARN+=(dnssec); fi

# Caddy and Pi-hole updates (update-check.sh, daily)
UPF=/var/lib/nxd-updates/status
if [ -r "$UPF" ]; then
  UPTS=$(sed -n 's/^TS=//p' "$UPF"); UPD=$(sed -n 's/^UPD=//p' "$UPF"); UPERR=$(sed -n 's/^ERR=//p' "$UPF")
  if [ $(( NOW - ${UPTS:-0} )) -gt 172800 ]; then UPDATES="not checked for 2 days"; WARN+=(update-check)
  elif [ -n "$UPD" ]; then UPDATES="$UPD"; WARN+=(update)
  else UPDATES="none"; fi
  [ -n "$UPERR" ] && { UPDATES="$UPDATES · could not check $UPERR"; WARN+=(update-check); }
else UPDATES="not checked yet"; WARN+=(update-check); fi

PROFAGE=$(( (NOW - $(stat -c %Y /srv/profile/*/nxd_doh.mobileconfig | sort -n | head -n1)) / 86400 ))
[ "$PROFAGE" -gt 9 ] && WARN+=(profile-old)
DOTOPEN=$(ss -tnH state established '( sport = :853 )' | awk '$4 !~ /^127\.0\.0\.1:/' | wc -l)
. /usr/local/sbin/check-since.inc
WLOG=$( { zcat -f /var/log/caddy/access-*.log.gz 2>/dev/null; cat /var/log/caddy/access.log; } | awk -v t="$SINCE" 'match($0,/"ts":[0-9]+/){ if ((substr($0,RSTART+5,RLENGTH-5)+0)>=t) print }')
DOHN=$(printf '%s\n' "$WLOG" | grep -E "$DOHRE" | grep -vc '127\.0\.0\.1')
LASTTS=$(printf '%s\n' "$WLOG" | grep -E "$DOHRE" | grep -v '127\.0\.0\.1' | tail -n1 | grep -oP '"ts":\K[0-9]+')
if [ -n "$LASTTS" ]; then DOHAGE="$(( (NOW-LASTTS)/60 ))min ago"; else DOHAGE="never"; fi
NOTDOH=$(printf '%s\n' "$WLOG" | grep -vE "$DOHRE" | grep -c .)
OTHERIPS=$(printf '%s\n' "$WLOG" | grep -vE "$DOHRE" | grep -oP '"remote_ip":"\K[^"]+' | sort -u | wc -l)
EXPECTED=" tcp/22 tcp/53 tcp/80 tcp/443 tcp/853 tcp/5335 tcp/8053 tcp/8080 tcp/8443 tcp/5399 tcp/8853 udp/53 udp/5399 udp/67 udp/123 udp/443 udp/5335 udp/5353 udp/51820 "
UNEXPECTED=$(ss -tulnH | awk '{n=split($5,a,":"); p=a[n]; if (p+0<32768) print $1"/"p}' | sort -u | while read -r k; do case "$EXPECTED" in *" $k "*) ;; *) printf '%s ' "$k";; esac; done)
[ -n "$UNEXPECTED" ] && WARN+=(listening)
