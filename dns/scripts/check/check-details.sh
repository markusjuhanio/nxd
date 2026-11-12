#!/bin/bash
pl() { [ "$1" = 1 ] && echo "$2" || echo "$3"; }
DOHRE="\"uri\":\"($(grep -oE "/dns-[0-9a-f]+" /opt/nxd/dns/data/users.lua | paste -sd"|"))[?\"]"
NOW=$(date +%s)
. /usr/local/sbin/check-since.inc
. /opt/nxd/dns/config.env
HOMEIP=$(dig +short "$DOMAIN" @127.0.0.1 -p 5335 +time=1 +tries=1 2>/dev/null | head -n1)
W=$(( (NOW-SINCE)/3600 )); [ "$W" -lt 1 ] && W=1
WL="24h"; [ "$SINCE" -gt $((NOW-86400)) ] && WL="since $(date -d @"$SINCE" +%H:%M)"

ALL=$( { zcat -f /var/log/caddy/access-*.log.gz 2>/dev/null; cat /var/log/caddy/access.log; } | awk -v t="$SINCE" 'match($0,/"ts":[0-9]+/){ if ((substr($0,RSTART+5,RLENGTH-5)+0)>=t) print }')
DOHL=$(printf '%s\n' "$ALL" | grep -E "$DOHRE" | grep -v '127\.0\.0\.1')
OTHER=$(printf '%s\n' "$ALL" | grep -vE "$DOHRE")

fmt() { sed -e :a -e 's/\(.*[0-9]\)\([0-9]\{3\}\)/\1,\2/;ta'; }
kfmt() { awk -v n="$1" 'BEGIN{ if (n>=1000) printf "%.1fk", n/1000; else printf "%d", n }'; }
row() { printf "  %-${LW:-10}s · %s\n" "$1" "$2"; }
ago() {
  local s=$1
  if [ "$s" -lt 120 ]; then echo "${s}s"; elif [ "$s" -lt 7200 ]; then echo "$((s/60))m"; elif [ "$s" -lt 172800 ]; then echo "$((s/3600))h"; else echo "$((s/86400))d"; fi
}
tag() {
  local ip="$1" h
  if [ -n "$HOMEIP" ] && [ "$ip" = "$HOMEIP" ]; then echo home; return; fi
  h=$(timeout 2 dig -x "$ip" +short +time=1 +tries=1 2>/dev/null | grep -v '^;' | head -n1 | sed 's/\.$//' | tr 'A-Z' 'a-z')
  case "$h" in
    "") echo "-";;
    *.inet.fi) echo Telia;;
    *dnainternet.fi|*.dna.fi) echo DNA;;
    *elisa*) echo Elisa;;
    *googleusercontent.com|*.google.com) echo Google;;
    *amazonaws.com) echo AWS;;
    *hetzner*) echo Hetzner;;
    *censys*) echo Censys;;
    *shodan*) echo Shodan;;
    *) echo "$h" | awk -F. '{ if (NF>=2) print $(NF-1)"."$NF; else print $0 }' | cut -c1-10;;
  esac
}
ipl() {
  while read -r n ip; do
    [ -z "$ip" ] && continue
    printf "  %6s · %s · %s\n" "$(echo "$n" | fmt)" "${ip:0:19}" "$(tag "$ip")"
  done
}

# DoH
TOTAL=$(printf '%s\n' "$DOHL" | grep -c .)
STAT=$(printf '%s\n' "$DOHL" | grep -oP '"status":\K[0-9]+' | sort | uniq -c)
OKN=$(echo "$STAT" | awk '$2==200{print $1}')
PCT=$(awk -v o="${OKN:-0}" -v t="$TOTAL" 'BEGIN{ if (t) printf "%.1f%%", o/t*100; else print "-" }')
LVL=$(awk -v o="${OKN:-0}" -v t="$TOTAL" 'BEGIN{ if (!t) print "IDLE"; else { p=o/t*100; print (p>=99)?"OK":((p>=95)?"WARN":"BAD") } }')
SPEED=$(printf '%s\n' "$DOHL" | grep -oP '"duration":\K[0-9.e+-]+' | sort -g | awk 'NF{a[n++]=$1; s+=$1} END{ if (n) { i=n-1; printf "avg %.0fms · max %.0fms", s/n*1000, a[i]*1000 } else print "-" }')
LASTTS=$(printf '%s\n' "$DOHL" | tail -n1 | grep -oP '"ts":\K[0-9]+')
if [ -n "$LASTTS" ]; then LAST="$(( (NOW-LASTTS)/60 ))m"; else LAST="never"; fi
ERR=$(echo "$STAT" | awk 'NF && $2!=200{print $1, $2}' | sort -rn | head -n 3 | awk '{printf "%s%s×%s", (NR>1?" · ":""), $1, $2}')
CL=$(printf '%s\n' "$DOHL" | grep -oP '"remote_ip":"\K[^"]+' | sort | uniq -c | sort -rn | head -n 3)

# DoT
DOTL=$(journalctl _TRANSPORT=kernel --since "$SINCE_DATE" | grep 'UFW ALLOW' | grep 'DPT=853' | grep -v 'SRC=127.0.0.1 ')
DOTN=$(printf '%s\n' "$DOTL" | grep -c .)
DOTIPS=$(printf '%s\n' "$DOTL" | grep -oP 'SRC=\K\S+' | sort | uniq -c | sort -rn | head -n 2)
DOTOPEN=$(ss -tnH state established '( sport = :853 )' | awk '$4 !~ /^127\.0\.0\.1:/' | wc -l)
DOTBLK=$(journalctl _TRANSPORT=kernel --since "$SINCE_DATE" | grep 'UFW BLOCK' | grep -c 'DPT=853')

# DNS: today's counts from dnsdist (Pi-hole keeps no query history)
. /opt/nxd/dns/scripts/lib/stats.inc
read -r PHQ PHB < <(awk '$1 == "_all" { print $2, $3 }' "$STATS_TODAY" 2>/dev/null) || true
PHPCT=$(awk -v q="${PHQ:-0}" -v b="${PHB:-0}" 'BEGIN{ if (q>0) printf "%.0f%%", b/q*100; else print "-" }')

# VPN
WGL=$(wg show wg0 latest-handshakes 2>/dev/null)
WGN=$(echo "$WGL" | grep -c .)
WGACT=$(echo "$WGL" | awk -v now="$NOW" '$2>0 && now-$2<300{a++} END{print a+0}')
WGLAST=$(echo "$WGL" | awk '$2>m{m=$2} END{print m+0}')
if [ "$WGLAST" -gt 0 ]; then WGAGO="last $(ago $((NOW-WGLAST))) ago"; else WGAGO="never"; fi

# Other
OREQ=$(printf '%s\n' "$OTHER" | grep -c .)
OIPS=$(printf '%s\n' "$OTHER" | grep -oP '"remote_ip":"\K[^"]+' | sort | uniq -c | sort -rn)
ONIP=$(echo "$OIPS" | grep -c .)
OST=$(printf '%s\n' "$OTHER" | grep -oP '"status":\K[0-9]+' | sort | uniq -c | sort -rn | awk '{printf "%s%s×%s", (NR>1?" · ":""), $2, $1}')
OPL=$(printf '%s\n' "$OTHER" | grep -oP '"uri":"\K[^"]+' | cut -c1-24 | sort | uniq -c | sort -rn | head -n 3)
OTL=$(echo "$OIPS" | grep . | head -n 3)

# Security
. /opt/nxd/dns/scripts/lib/ratelimit.inc
DROP=$(/usr/local/sbin/check-ports.sh | awk '{for(i=1;i<=NF;i++) if ($i ~ /^(SRC|PROTO|DPT)=/) {sub(/^[A-Z]+=/,"",$i); printf "%s ", $i}; print ""}' | sort | uniq -c | sort -rn | head -n 3)
if [ $((RLIP+RLUSR)) -eq 0 ]; then LIM=0; else LIM="$((RLIP+RLUSR)) refused"; fi
if [ -n "$DROP" ]; then DRP="$(echo "$DROP" | awk '{s+=$1} END{print s}')"; else DRP=0; fi
FC=$(/usr/local/bin/file-check 2>&1)
FH=$(echo "$FC" | head -n 1); FS=${FH#Files · }

# Upkeep
BKF=/var/lib/admin-audit/backup.status
if [ -r "$BKF" ]; then
  BKTS=$(sed -n 's/^TS=//p' "$BKF"); BKN=$(sed -n 's/^COUNT=//p' "$BKF"); BKFREE=$(sed -n 's/^FREE=//p' "$BKF")
  BK="backup $(( (NOW - ${BKTS:-0}) / 3600 ))h ago · ${BKN:-0} $(pl "${BKN:-0}" copy copies) · ${BKFREE:-?} free"
else
  BK="backup none"
fi
MBKF=/var/lib/admin-audit/manual-backup.status
if [ -r "$MBKF" ]; then
  MBTS=$(sed -n 's/^TS=//p' "$MBKF"); MBD=$(( (NOW - ${MBTS:-0}) / 86400 ))
  MBK="manual ${MBD}d ago"
else
  MBK="manual none"
fi
cert_days() { local e; e=$(openssl x509 -in "$1" -noout -enddate 2>/dev/null | cut -d= -f2); [ -n "$e" ] && echo "$(( ($(date -d "$e" +%s) - NOW) / 86400 ))d" || echo "-"; }
WCRT=$(ls /var/lib/caddy/.local/share/caddy/certificates/*/wildcard_.*/wildcard_.*.crt 2>/dev/null | head -n1)

# Machine
MEMUSED=$(awk '/^MemTotal/{t=$2} /^MemFree/{f=$2} /^Buffers/{b=$2} /^Cached/{c=$2} /^SReclaimable/{s=$2} END{printf "%d/%dMB", (t-f-b-c-s)/1024, t/1024}' /proc/meminfo)
SWAP=$(free -m | awk '/Swap:/{print $3}')
TOPM=$(ps -eo comm,rss | awk 'NR>1 && $1 !~ /^(check-|ps$|awk$|sort$|sudo$|bash$)/ {m[$1]+=$2} END{for (k in m) print m[k], k}' | sort -rn | head -n 2 | awk '{printf "%s%s %dM", (NR>1?" · ":""), $2, $1/1024}')
psi() { awk '/^some/{split($4,c,"="); printf "%.1f", c[2]}' /proc/pressure/$1 2>/dev/null; }
SM=$(smartctl -H -A /dev/sda 2>/dev/null)
SL=$(echo "$SM" | awk '/Remaining_Lifetime_Perc/{print $10}')
SDT=$(echo "$SM" | awk '/Temperature_Celsius/{print $10}')
SW=$(echo "$SM" | awk '/Host_Writes_32MiB/{printf "%.0f", $10*32/1024}')
SE=$(echo "$SM" | awk '/Total_Erase_Count/{print $10}')
SB=$(echo "$SM" | awk '/Initial_Bad_Block_Count/{print $10}')
SF=$(echo "$SM" | awk '/Program_Fail_Cnt_Total|Erase_Fail_Count_Total/{s+=$10} END{print s+0}')
SR=$(echo "$SM" | awk '/Reallocated_Event_Count/{print $10}')
DU=$(du -xsm /var/log /var/lib /opt /home 2>/dev/null | sort -rn | head -n 2 | awk '{v=$1"M"; if ($1>=1024) v=sprintf("%.1fG", $1/1024); printf "%s%s %s", (NR>1?" · ":""), $2, v}')
TEMPV=$(sensors 2>/dev/null | grep -oP 'Core 0:\s+\+\K[0-9]+')
THR=$(cat /sys/devices/system/cpu/cpu0/thermal_throttle/core_throttle_count 2>/dev/null)

# Output
echo "== $(hostname) $(date +%H:%M) · ${WL} == $LVL"
echo
echo "DOH · $(echo "$TOTAL" | fmt) req · $PCT ok"
LW=6
row "Speed" "$SPEED · last $LAST"
[ -n "$ERR" ] && row "Errors" "$ERR"
if [ -n "$CL" ]; then echo "$CL" | ipl; else echo "  no clients"; fi
echo
echo "DOT · $DOTN $(pl "$DOTN" conn conns) · $DOTOPEN active$([ "$DOTBLK" -gt 0 ] && echo " · $DOTBLK blocked")"
[ -n "$DOTIPS" ] && echo "$DOTIPS" | ipl
echo
echo "DNS · today · $(kfmt "${PHQ:-0}") q · blocked $PHPCT"
echo "VPN · $WGN $(pl "$WGN" peer peers) · $WGACT active · $WGAGO"
echo
echo "OTHER · $OREQ req · $ONIP $(pl "$ONIP" IP IPs)"
LW=6
[ -n "$OST" ] && row "Status" "$OST"
[ -n "$OPL" ] && echo "$OPL" | awk '{ printf "  %6s · %s\n", $1, $2 }'
[ -n "$OTL" ] && echo "$OTL" | ipl
echo
echo "SECURITY · limits $LIM · dropped $DRP · files $FS"
[ $((RLIP+RLUSR)) -gt 0 ] && rl_rows
[ -n "$DROP" ] && echo "$DROP" | awk '{ printf "  %6s · %s %s %s\n", $1, $2, $3, $4 }'
if [ "$FS" != OK ]; then
  echo "$FC" | tail -n +2 | head -n 3 | sed 's/^ *//' | awk '{ s=$1; $1=""; sub(/^ /,""); p=$0; if (length(p)>35) p=".." substr(p, length(p)-34); printf "  %-7s · %s\n", s, p }'
  M=$(echo "$FC" | tail -n +2 | wc -l); [ "$M" -gt 3 ] && echo "  + $((M-3)) more"
fi
echo
echo "UPKEEP · $BK · $MBK"
LW=4
row "Cert" "$(cert_days "$WCRT") left · DoT $(cert_days /etc/dnsdist/tls/wildcard.crt)"
. /opt/nxd/dns/scripts/lib/gravity.inc
row "Lists" "$LISTS"
echo
echo "MACHINE"
LW=10
row "Memory" "$MEMUSED · swap ${SWAP:-0}MB"
row "Top" "${TOPM:--}"
row "Pressure" "cpu $(psi cpu) · mem $(psi memory) · io $(psi io)%"
if [ -n "$SM" ]; then
  row "SSD" "${SL:--}% life · ${SDT:--}°C"
  row "SSD wear" "${SW:--}GiB written · ${SE:--} erases"
  row "SSD errors" "bad ${SB:-0} · fails ${SF:-0} · realloc ${SR:-0}"
fi
row "Disk" "$(df -BG --output=used,size / | awk 'NR==2{gsub(/G/,""); printf "%d/%dGB", $1, $2}')"
row "Largest" "${DU:--}"
row "Temp" "${TEMPV:-?}°C · throttled ${THR:-n/a}"
