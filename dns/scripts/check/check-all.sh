#!/bin/bash
pl() { [ "$1" = 1 ] && echo "$2" || echo "$3"; }
. /opt/nxd/dns/config.env; export DOMAIN
CRT=/var/lib/caddy/.local/share/caddy/certificates/acme-v02.api.letsencrypt.org-directory/wildcard_.$DOMAIN/wildcard_.$DOMAIN.crt
DOH=$(/usr/local/sbin/check-doh-path.sh)
NOW=$(date +%s)
WARN=()

BAD=""
for s in caddy dnsdist unbound pihole-FTL; do
  [ "$(systemctl is-active $s)" = active ] || BAD="$BAD $s"
done
if [ -z "$BAD" ]; then SVC="OK (4/4)"; else SVC="DOWN:$BAD"; WARN+=(services); fi

END=$(openssl x509 -in "$CRT" -noout -enddate | cut -d= -f2)
DAYS=$(( ($(date -d "$END" +%s) - NOW) / 86400 ))
CERT="${DAYS}d left"
[ "$DAYS" -lt 30 ] && { CERT="$CERT LOW"; WARN+=(cert); }
DEND=$(openssl x509 -in /etc/dnsdist/tls/wildcard.crt -noout -enddate 2>/dev/null | cut -d= -f2)
if [ -z "$DEND" ]; then
  CERT="$CERT · DoT missing"; WARN+=(dot-cert)
elif [ "$DEND" != "$END" ]; then
  DDAYS=$(( ($(date -d "$DEND" +%s) - $(date +%s)) / 86400 ))
  CERT="$CERT · DoT ${DDAYS}d"
  [ "$DDAYS" -lt 21 ] && WARN+=(dot-cert)
fi

WG=$(wg show wg0 latest-handshakes | awk -v now="$NOW" '{n++; if ($2>0 && now-$2<300) a++} END{printf "%d %s, %d active", n, (n==1?"peer":"peers"), a}')


LOW=$(/usr/local/sbin/check-ports.sh | wc -l)
[ "$LOW" -gt 50 ] && WARN+=(dropped)

. /usr/local/sbin/check-since.inc
DOTLINES=$(journalctl _TRANSPORT=kernel --since "$SINCE_DATE" | grep 'UFW ALLOW' | grep 'DPT=853' | grep -v 'SRC=127.0.0.1 ')
DOUT=$(journalctl _TRANSPORT=kernel --since "$SINCE_DATE" | grep -c 'DNSDIST-OUT')
[ "$DOUT" -gt 0 ] && WARN+=(dnsdist-out)
OVHAGE=$(( $(date +%s) - $(stat -c %Y /var/log/ovh-dyn.log 2>/dev/null || echo 0) ))
grep -qE "^(good|nochg)" /var/log/ovh-dyn.log 2>/dev/null && [ "$OVHAGE" -lt 900 ] || WARN+=(ovh-dyn)
DOT=$(echo -n "$DOTLINES" | grep -c .)
DOTIP=$(echo "$DOTLINES" | grep -oP 'SRC=\K\S+' | sort -u | wc -l)

MEM=$(free -m | awk '/Mem:/{print $7}')
MEMUSED=$(awk '/^MemTotal/{t=$2} /^MemFree/{f=$2} /^Buffers/{b=$2} /^Cached/{c=$2} /^SReclaimable/{s=$2} END{printf "%d/%dMB", (t-f-b-c-s)/1024, t/1024}' /proc/meminfo)
[ "$MEM" -lt 200 ] && WARN+=(memory)

DISK=$(df -BG --output=avail / | tail -n1 | tr -dc 0-9)
[ "$DISK" -lt 3 ] && WARN+=(disk)

TEMP=$(sensors 2>/dev/null | grep -oP 'Core 0:\s+\+\K[0-9]+')
[ -n "$TEMP" ] && [ "$TEMP" -gt 80 ] && WARN+=(temp)

SM=$(smartctl -H -A /dev/sda 2>/dev/null)
SSDOK=$(echo "$SM" | grep -c 'PASSED')
SSDL=$(echo "$SM" | awk '/Remaining_Lifetime_Perc/{print $10}')
SSDT=$(echo "$SM" | awk '/Temperature_Celsius/{print $10}')
SSDBAD=$(echo "$SM" | awk '/Reallocated_Event_Count|Program_Fail_Cnt_Total|Erase_Fail_Count_Total/{s+=$10} END{print s+0}')
if [ "$SSDOK" -ne 1 ] || [ "${SSDBAD:-0}" -gt 0 ] || { [ -n "$SSDL" ] && [ "$SSDL" -lt 80 ]; } || { [ -n "$SSDT" ] && [ "$SSDT" -gt 60 ]; }; then SSD="CHECK"; WARN+=(ssd); else SSD="OK"; fi

read L1 L5 L15 _ < /proc/loadavg
[ "${L15%.*}" -ge 1 ] && WARN+=(load)

PSI=$(grep -oP '^some.*avg300=\K[0-9.]+' /proc/pressure/cpu 2>/dev/null); PSI=${PSI:-0}
[ "${PSI%.*}" -ge 10 ] && WARN+=(cpu-wait)

SWAP=$(free -m | awk '/Swap:/{print $3}'); SWAP=${SWAP:-0}
[ "$SWAP" -gt 100 ] && WARN+=(swap)

IDLE="n/a"
LAST=$(ls -d /sys/devices/system/cpu/cpu0/cpuidle/state* 2>/dev/null | sort -V | tail -n1)
if [ -n "$LAST" ]; then
  UP=$(cut -d. -f1 /proc/uptime)
  IDLE="$(awk -v t="$(cat $LAST/time)" -v up="$UP" 'BEGIN{printf "%.0f", t/(up*1000000)*100}')%"
fi

THR=/sys/devices/system/cpu/cpu0/thermal_throttle/core_throttle_count
THROTTLE=$([ -r "$THR" ] && cat "$THR" || echo n/a)

TOP=$(top -bn2 -d1 | awk '/^ *PID/{n++} n==2 && $1 ~ /^[0-9]+$/ && $12 !~ /^(kworker|ksoftirqd|kswapd|rcu|migration|jbd2|kcompactd|khugepaged|watchdog|irq|top|check-all.sh|sudo|bash)/{printf "%s %s%%", $12, $9; exit}')

. /usr/local/sbin/check-extra.inc
. /usr/local/sbin/check-extra2.inc
[ "$NOTDOH" -gt 500 ] && WARN+=(caddy-requests)
FILES=$(/usr/local/bin/file-check | head -n1); FILES=${FILES#Files · }; [ "$FILES" = OK ] || WARN+=(files)
BKF=/var/lib/admin-audit/backup.status
if [ -r "$BKF" ]; then
  BKTS=$(sed -n 's/^TS=//p' "$BKF"); BKN=$(sed -n 's/^COUNT=//p' "$BKF")
  BKH=$(( (NOW - ${BKTS:-0}) / 3600 ))
  BACKUP="${BKH}h ago · ${BKN:-0} $([ "${BKN:-0}" = 1 ] && echo copy || echo copies)"
  [ "$BKH" -gt 36 ] && { BACKUP="$BACKUP · LATE"; WARN+=(backup); }
else
  BACKUP="none"; WARN+=(backup)
fi
MBKF=/var/lib/admin-audit/manual-backup.status
if [ -r "$MBKF" ]; then
  MBTS=$(sed -n 's/^TS=//p' "$MBKF")
  MBSECS=$(( NOW - ${MBTS:-0} ))
  MBAGE=$(( MBSECS / 86400 ))
  MANBK="${MBAGE}d ago"
  [ "$MBSECS" -gt $((14*86400)) ] && { MANBK="$MANBK · LATE"; WARN+=(manual-backup); }
else
  MANBK="none"; WARN+=(manual-backup)
fi
ALF=/var/lib/admin-audit/admin-log.status
if [ -r "$ALF" ]; then
  ALTS=$(sed -n 's/^TS=//p' "$ALF")
  ALSECS=$(( NOW - ${ALTS:-0} ))
  ADMINLOG="$(( ALSECS / 3600 ))h ago"
  [ "$ALSECS" -gt 7200 ] && { ADMINLOG="$ADMINLOG · LATE"; WARN+=(admin-log); }
else
  ADMINLOG="none"; WARN+=(admin-log)
fi
. /opt/nxd/dns/scripts/lib/gravity.inc
[ "$GRVLATE" = 1 ] && WARN+=(lists)
# today's DNS queries from dnsdist's daily counts (DoH and DoT)
. /opt/nxd/dns/scripts/lib/stats.inc
read -r SQ SB < <(awk '$1 == "_all" { print $2, $3 }' "$STATS_TODAY" 2>/dev/null) || true
QTODAY=$(awk -v q="${SQ:-0}" -v b="${SB:-0}" 'BEGIN{ printf "%d today · ", q; if (q>0) printf "%.0f%% blocked", b/q*100; else printf "- blocked" }')
WL="24h"; [ "$SINCE" -gt $((NOW-86400)) ] && WL="since $(date -d @"$SINCE" +%H:%M)"
# a kernel or library update waits for a reboot (Debian creates this file)
REBOOT=""; [ -e /var/run/reboot-required ] && { REBOOT=" · REBOOT needed"; WARN+=(reboot); }
MW=(); NW=(); for w in "${WARN[@]}"; do case $w in memory|swap|disk|log-space|temp|load|cpu-wait|ssd|reboot) MW+=("$w");; *) NW+=("$w");; esac; done
NS=OK; [ ${#NW[@]} -gt 0 ] && NS="CHECK ${NW[*]}"
MS=OK; [ ${#MW[@]} -gt 0 ] && MS="CHECK ${MW[*]}"
ST="network $NS · machine $MS"
NUSERS=$(grep -oP 'user="\K[^"]+' /opt/nxd/dns/data/users.lua | sort -u | wc -l)
NPROFS=$(grep -c 'user=' /opt/nxd/dns/data/users.lua)
NACCTS=$(grep -c "{ id=" /opt/nxd/dns/data/accounts.lua 2>/dev/null || true)
echo "== $(hostname) $(date +%H:%M) == $ST"
echo
echo "WORKS"
printf "  %-10s · %s\n" "Services" "$SVC"
printf "  %-10s · %s\n" "DoH test" "$([ "$DOHCODE" = 200 ] && echo OK || echo "FAIL (HTTP $DOHCODE)")"
printf "  %-10s · %s\n" "DoT test" "$DOTTEST"
printf "  %-10s · %s\n" "DNS" "$([ -n "$DNSOK" ] && echo OK || echo FAIL) · ads $ADBLOCK · DNSSEC $DNSSEC"
echo
echo "USAGE · $WL"
printf "  %-10s · %s\n" "Users" "$NACCTS $(pl "$NACCTS" account accounts) · $NUSERS $(pl "$NUSERS" user users) · $NPROFS $(pl "$NPROFS" profile profiles)"
printf "  %-10s · %s\n" "VPN" "${WG/, / · }"
printf "  %-10s · %s\n" "DoH" "$DOHN req · last $DOHAGE"
printf "  %-10s · %s\n" "DoT" "$DOT $(pl "$DOT" conn conns) · $DOTIP $(pl "$DOTIP" IP IPs) · $DOTOPEN active"
printf "  %-10s · %s\n" "Queries" "$QTODAY"
echo
echo "SECURITY · $WL"
printf "  %-10s · %s\n" "Other" "$NOTDOH req · $OTHERIPS $(pl "$OTHERIPS" IP IPs)"
printf "  %-10s · %s\n" "Dropped" "$LOW"
printf "  %-10s · %s\n" "Listening" "$([ -z "$UNEXPECTED" ] && echo OK || echo "NEW $UNEXPECTED")"
printf "  %-10s · %s\n" "Files" "$FILES"
printf "  %-10s · %s\n" "Admin log" "$ADMINLOG"
echo
echo "UPKEEP"
printf "  %-10s · %s\n" "Cert" "$CERT"
printf "  %-10s · %s\n" "Profiles" "oldest signed ${PROFAGE}d ago"
printf "  %-10s · %s\n" "Backup" "$BACKUP"
printf "  %-10s · %s\n" "Manual" "$MANBK"
printf "  %-10s · %s\n" "Lists" "$LISTS"
printf "  %-10s · %s\n" "Updates" "$UPDATES"
. /opt/nxd/dns/scripts/lib/ratelimit.inc
printf "  %-10s · %s\n" "Limits" "$([ $((RLIP+RLUSR)) -eq 0 ] && echo none || echo "ip $RLIP · users $RLUSR")"
echo
echo "MACHINE"
printf "  %-10s · %s\n" "Uptime" "$(awk '{d=int($1/86400); h=int($1%86400/3600); m=int($1%3600/60); if (d>0) printf "%dd %dh", d, h; else if (h>0) printf "%dh %dmin", h, m; else printf "%dmin", m}' /proc/uptime)$REBOOT"
printf "  %-10s · %s\n" "Memory" "$MEMUSED · swap ${SWAP}MB"
printf "  %-10s · %s\n" "Disk" "$(df -BG --output=used,size / | awk 'NR==2{gsub(/G/,""); printf "%d/%dGB", $1, $2}')"
printf "  %-10s · %s\n" "SSD" "$SSD · ${SSDL:--}% life · ${SSDT:--}°C"
printf "  %-10s · %s\n" "Log space" "$(df -BM --output=used,size /var/log | awk 'NR==2{gsub(/M/,""); printf "%d/%dMB", $1, $2}')"
printf "  %-10s · %s\n" "Temp" "${TEMP:-?}°C · load $L1 $L5 $L15"
printf "  %-10s · %s\n" "CPU" "idle $IDLE · wait ${PSI}%"
printf "  %-10s · %s\n" "Top" "${TOP:-n/a}"
