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
errname() {
  case "$1" in
    400) echo "bad request";; 403) echo "forbidden";; 429) echo "rate limited";;
    499) echo "client closed";; 502) echo "dnsdist no reply";;
    503) echo "unavailable";; 504) echo "timeout";; *) echo "";;
  esac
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
if [ -n "$LASTTS" ]; then LAST="$(( (NOW-LASTTS)/60 ))m ago"; else LAST="never"; fi

# DoT
DOTL=$(journalctl _TRANSPORT=kernel --since "$SINCE_DATE" | grep 'UFW ALLOW' | grep 'DPT=853' | grep -v 'SRC=127.0.0.1 ')
DOTN=$(printf '%s\n' "$DOTL" | grep -c .)
DOTIPS=$(printf '%s\n' "$DOTL" | grep -oP 'SRC=\K\S+' | sort | uniq -c | sort -rn | head -n 2)
DOTOPEN=$(ss -tnH state established '( sport = :853 )' | awk '$4 !~ /^127\.0\.0\.1:/' | wc -l)
DOTBLK=$(journalctl _TRANSPORT=kernel --since "$SINCE_DATE" | grep 'UFW BLOCK' | grep -c 'DPT=853')

# Pi-hole
PH=$(pihole-FTL sqlite3 /etc/pihole/pihole-FTL.db "select count(*), coalesce(sum(status in (1,4,5,6,7,8,9,10,11,15,16)),0) from queries where timestamp>$SINCE;" 2>/dev/null)
PHQ=${PH%%|*}; PHB=${PH##*|}
PHPCT=$(awk -v q="${PHQ:-0}" -v b="${PHB:-0}" 'BEGIN{ if (q>0) printf "%.0f%%", b/q*100; else print "-" }')

# Other
OREQ=$(printf '%s\n' "$OTHER" | grep -c .)
OIPS=$(printf '%s\n' "$OTHER" | grep -oP '"remote_ip":"\K[^"]+' | sort | uniq -c | sort -rn)
DROP=$(/usr/local/sbin/check-ports.sh | awk '{for(i=1;i<=NF;i++) if ($i ~ /^(SRC|PROTO|DPT)=/) {sub(/^[A-Z]+=/,"",$i); printf "%s ", $i}; print ""}' | sort | uniq -c | sort -rn | head -n 5)

echo "== $(hostname) $(date +%H:%M) · ${WL} == $LVL"
echo
echo "DoH · $(echo "$TOTAL" | fmt) req · $PCT ok"
echo "  $SPEED · last $LAST"
echo "$STAT" | awk 'NF && $2!=200' | grep -q . && echo "  Errors:"
echo "$STAT" | awk 'NF && $2!=200{print $1, $2}' | sort -rn | head -n 3 | while read -r n c; do
  printf "  %6s · %s %s\n" "$n" "$c" "$(errname "$c")"
done
CL=$(printf '%s\n' "$DOHL" | grep -oP '"remote_ip":"\K[^"]+' | sort | uniq -c | sort -rn | head -n 3)
[ -n "$CL" ] && echo "  IPs:"
if [ -n "$CL" ]; then echo "$CL" | ipl; else echo "  no clients"; fi
echo
echo "DoT · $DOTN $(pl "$DOTN" conn conns) · $DOTOPEN active$([ "$DOTBLK" -gt 0 ] && echo " · $DOTBLK blocked")"
[ -n "$DOTIPS" ] && echo "$DOTIPS" | ipl
echo
echo "DNS · $(kfmt "${PHQ:-0}") q · blocked $PHPCT"
echo
WGNOW=$(date +%s)
WGL=$(wg show wg0 latest-handshakes 2>/dev/null)
WGA=$(wg show wg0 allowed-ips 2>/dev/null)
WGN=$(echo "$WGL" | grep -c .)
WGACT=$(echo "$WGL" | awk -v now="$WGNOW" '$2>0 && now-$2<300{a++} END{print a+0}')
echo "VPN · $WGN $([ "$WGN" = 1 ] && echo peer || echo peers) · $WGACT active"
echo "$WGL" | grep . | while read -r k t; do
  ip=$(echo "$WGA" | awk -v k="$k" '$1==k{print $2}' | cut -d/ -f1)
  if [ "$t" -gt 0 ]; then
    s=$((WGNOW - t))
    if [ "$s" -lt 120 ]; then a="${s}s"; elif [ "$s" -lt 7200 ]; then a="$((s/60))m"; elif [ "$s" -lt 172800 ]; then a="$((s/3600))h"; else a="$((s/86400))d"; fi
    printf "  %6s ago · %s\n" "$a" "$ip"
  else
    printf "  %6s · %s\n" "never" "$ip"
  fi
done

echo
echo "OTHER · $OREQ req · $(n=$(echo "$OIPS" | grep -c .); echo "$n $(pl "$n" IP IPs)")"
ST=$(printf '%s\n' "$OTHER" | grep -oP '"status":\K[0-9]+' | sort | uniq -c | sort -rn | awk '{printf "%s%s×%s", (NR>1?" · ":""), $2, $1}'); [ -n "$ST" ] && echo "  Status: $ST"
PL=$(printf '%s\n' "$OTHER" | grep -oP '"uri":"\K[^"]+' | cut -c1-24 | sort | uniq -c | sort -rn | head -n 6)
[ -n "$PL" ] && echo "  Paths:"
[ -n "$PL" ] && echo "$PL" | awk '{ printf "  %6s · %s\n", $1, $2 }'
TL=$(echo "$OIPS" | grep . | head -n 5)
[ -n "$TL" ] && echo "  IPs:"
[ -n "$TL" ] && echo "$TL" | ipl
echo
. /opt/nxd/dns/scripts/lib/ratelimit.inc
if [ $((RLIP+RLUSR)) -eq 0 ]; then echo "LIMITS  · none"; else echo "LIMITS  · $((RLIP+RLUSR)) refused"; rl_rows; fi
[ $((RLIP+RLUSR)) -gt 0 ] && echo
if [ -n "$DROP" ]; then
  echo "DROPPED"
  echo "$DROP" | awk '{ printf "  %6s · %s %s %s\n", $1, $2, $3, $4 }'
else
  echo "DROPPED · none"
fi

FC=$(/usr/local/bin/file-check 2>&1)
FH=$(echo "$FC" | head -n 1)
if [ "$FH" = "Files · OK" ]; then
  echo "FILES   · OK"
else
  echo "FILES   · ${FH#Files · }"
  echo "$FC" | tail -n +2 | head -n 5 | sed 's/^ *//' | awk '{ s=$1; $1=""; sub(/^ /,""); p=$0; if (length(p)>35) p=".." substr(p, length(p)-34); printf "  %-7s · %s\n", s, p }'
  M=$(echo "$FC" | tail -n +2 | wc -l)
  [ "$M" -gt 5 ] && echo "  + $((M-5)) more"
fi

BKF=/var/lib/admin-audit/backup.status
if [ -r "$BKF" ]; then
  BKTS=$(sed -n 's/^TS=//p' "$BKF"); BKS=$(sed -n 's/^SIZE=//p' "$BKF")
  BKN=$(sed -n 's/^COUNT=//p' "$BKF"); BKFREE=$(sed -n 's/^FREE=//p' "$BKF")
  BKH=$(( ($(date +%s) - ${BKTS:-0}) / 3600 ))
  echo "BACKUP  · ${BKH}h ago"
  echo "  $(numfmt --to=iec --suffix=B "${BKS:-0}") · ${BKN:-0} $([ "${BKN:-0}" = 1 ] && echo copy || echo copies) · ${BKFREE:-?} free"
else
  echo "BACKUP  · none"
fi

echo
echo "MEMORY  · $(free -m | awk '/Mem:/{printf "%d/%dMB", $3, $2}') · swap $(free -m | awk '/Swap:/{print $3}')MB"
ps -eo comm,rss --sort=-rss | awk 'NR>1 && NR<=6{ printf "  %6dMB · %s\n", $2/1024, $1 }'
echo
echo "PRESSURE · stall % (10s · 60s · 5m)"
for r in cpu memory io; do
  awk -v r="$r" '/^some/{ split($2,a,"="); split($3,b,"="); split($4,c,"="); printf "  %-6s · %s · %s · %s\n", r, a[2], b[2], c[2] }' /proc/pressure/$r 2>/dev/null
done
echo
SM=$(smartctl -H -A /dev/sda 2>/dev/null)
if [ -n "$SM" ]; then
  SL=$(echo "$SM" | awk '/Remaining_Lifetime_Perc/{print $10}')
  SDT=$(echo "$SM" | awk '/Temperature_Celsius/{print $10}')
  SW=$(echo "$SM" | awk '/Host_Writes_32MiB/{printf "%.0f", $10*32/1024}')
  SE=$(echo "$SM" | awk '/Total_Erase_Count/{print $10}')
  SB=$(echo "$SM" | awk '/Initial_Bad_Block_Count/{print $10}')
  SF=$(echo "$SM" | awk '/Program_Fail_Cnt_Total|Erase_Fail_Count_Total/{s+=$10} END{print s+0}')
  SR=$(echo "$SM" | awk '/Reallocated_Event_Count/{print $10}')
  SH=$(echo "$SM" | awk '/Power_On_Hours/{print $10}')
  echo "SSD     · ${SL:--}% life · ${SDT:--}°C$([ -n "$SH" ] && echo " · $((SH/24))d on")"
  echo "  ${SW:--} GiB written · ${SE:--} erases"
  echo "  bad blocks ${SB:-0} · write fails ${SF:-0} · reallocated ${SR:-0}"
fi
echo
echo "DISK    · $(df -BG --output=used,size,pcent / | awk 'NR==2{gsub(/G/,""); printf "%d/%dGB · %s", $1, $2, $3}')"
du -xsm /var/log /var/lib /opt /home 2>/dev/null | sort -rn | head -n 3 | awk '{ printf "  %6dMB · %s\n", $1, $2 }'
echo "  log space $(df -BM --output=used,size /var/log | awk 'NR==2{gsub(/M/,""); printf "%d/%dMB", $1, $2}')"
echo
TEMPV=$(sensors 2>/dev/null | grep -oP 'Core 0:\s+\+\K[0-9]+')
THR=$(cat /sys/devices/system/cpu/cpu0/thermal_throttle/core_throttle_count 2>/dev/null)
echo "TEMP    · ${TEMPV:-?}°C · throttled ${THR:-n/a}"
cert_days() { local e; e=$(openssl x509 -in "$1" -noout -enddate 2>/dev/null | cut -d= -f2); [ -n "$e" ] && echo "$(( ($(date -d "$e" +%s) - $(date +%s)) / 86400 ))d" || echo "-"; }
WCRT=$(ls /var/lib/caddy/.local/share/caddy/certificates/*/wildcard_.*/wildcard_.*.crt 2>/dev/null | head -n1)
echo "CERT    · $(cert_days "$WCRT") left · DoT $(cert_days /etc/dnsdist/tls/wildcard.crt)"
