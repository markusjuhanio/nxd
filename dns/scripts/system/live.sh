#!/bin/bash
# live: real-time view of DoH, DoT, VPN, web, firewall and rate-limit events. Ctrl-C to quit.
[ "$(id -u)" -eq 0 ] || exec sudo "$0" "$@"
IV=${1:-30}
[[ "$IV" =~ ^[0-9]+$ ]] && [ "$IV" -ge 5 ] || { echo "usage: live [seconds, min 5]"; exit 1; }
DOH=$(grep -oE '/dns-[0-9a-f]+' /opt/nxd/dns/data/users.lua | paste -sd'|')
TAG=/opt/nxd/dns/scripts/system/ip-tag.sh
STATS=/run/dnsdist/ratelimit.stats
trap 'trap - INT TERM EXIT; kill 0' INT TERM EXIT
clear
echo "live: DoH per $IV s, DoT, SSH, SUDO, FILE, VPN, WEB, FW, OUT, LIMIT · ctrl-c to quit"

# WEB: non-DoH requests one by one, DoH summarised every $IV s
tail -n0 -F /var/log/caddy/access.log 2>/dev/null | awk -W interactive -v doh="$DOH" -v tag="$TAG" -v iv="$IV" '
function f(re, s,   m) { if (match(s, re)) { m = substr(s, RSTART, RLENGTH); sub(/^"[a-z_]+":"?/, "", m); sub(/"$/, "", m); return m } return "" }
function tg(ip,   cmd, r) { if (ip in C) return C[ip]; cmd = tag " " ip; r = ""; cmd | getline r; close(cmd); C[ip] = (r == "" ? "-" : r); return C[ip] }
{
  ts = f("\"ts\":[0-9]+", $0) + 0
  if ($0 ~ doh) {
    b = int(ts / iv); n++
    if (st == "") st = b
    if (b != st) { printf "%s  \033[2mDoH   %d req/%ds\033[0m\n", strftime("%H:%M:%S", st * iv + iv), n - 1, iv; fflush(); st = b; n = 1 }
    next
  }
  ip = f("\"remote_ip\":\"[^\"]+\"", $0); code = f("\"status\":[0-9]+", $0)
  meth = f("\"method\":\"[A-Z]+\"", $0); uri = f("\"uri\":\"[^\"]*\"", $0)
  gsub(/\/p-[A-Za-z0-9_-]+/, "/p-***", uri)
  if (length(uri) > 28) uri = substr(uri, 1, 27) "~"
  col = (code ~ /^[45]/) ? "\033[33m" : (code == 0 ? "\033[2m" : "\033[32m")
  printf "%s  %sWEB   %s %s %s · %s · %s\033[0m\n", strftime("%H:%M:%S", ts), col, code, meth, uri, ip, tg(ip)
  fflush()
}' &

# FW: dropped connections from the kernel log
journalctl -k -f -n0 --no-pager -o short 2>/dev/null | grep --line-buffered 'UFW BLOCK' | grep --line-buffered -v 'DST=\(224\|239\|255\)\.' | awk -W interactive -v tag="$TAG" '
function tg(ip,   cmd, r) { if (ip in C) return C[ip]; cmd = tag " " ip; r = ""; cmd | getline r; close(cmd); C[ip] = (r == "" ? "-" : r); return C[ip] }
{ src = dpt = pr = ""; syn = 0
  for (i = 1; i <= NF; i++) { if ($i ~ /^SRC=/) src = substr($i, 5); if ($i ~ /^DPT=/) dpt = substr($i, 5); if ($i ~ /^PROTO=/) pr = substr($i, 7); if ($i == "SYN") syn = 1 }
  if ((dpt == 80 || dpt == 443 || dpt == 853) && !syn) next
  if (src ~ /^[0-9.]+$/) t = tg(src); else t = "-"
  printf "%s  \033[31mFW    %s -> %s %s · %s\033[0m\n", $3, src, (dpt == "" ? "-" : ":" dpt), pr, t; fflush() }' &

# LIMIT: new rate-limit refusals counted by dnsdist, per counter (ip / users)
declare -A LP
while IFS='=' read -r k v; do LP[$k]=$v; done < "$STATS" 2>/dev/null
while sleep 2; do
  [ -r "$STATS" ] || continue
  while IFS='=' read -r k v; do
    [[ "$v" =~ ^[0-9]+$ ]] || continue
    d=$(( v - ${LP[$k]:-0} ))
    [ "$d" -gt 0 ] && printf "%s  \033[35mLIMIT +%d refused · %s\033[0m\n" "$(date +%H:%M:%S)" "$d" "$k"
    LP[$k]=$v
  done < "$STATS"
done &

# DoT: real DoT connections. the firewall line (DPT=853) gives the real source,
# the DOT-REAL marker (caddy -> dnsdist) confirms it became a DoT session.
journalctl -k -f -n0 --no-pager -o short 2>/dev/null | grep --line-buffered -E 'DOT-REAL|UFW ALLOW.* DPT=853 ' | awk -W interactive -v tag="$TAG" '
function tg(ip,   cmd, r) { if (ip in C) return C[ip]; cmd = tag " " ip; r = ""; cmd | getline r; close(cmd); C[ip] = (r == "" ? "-" : r); return C[ip] }
{ src = ""
  for (i = 1; i <= NF; i++) if ($i ~ /^SRC=/) src = substr($i, 5)
  if ($0 ~ /UFW ALLOW/) { last = src; next }
  ip = (last != "" ? last : "local"); last = ""
  printf "%s  \033[36mDoT   conn · %s · %s\033[0m\n", $3, ip, (ip ~ /^[0-9.]+$/ ? tg(ip) : "-"); fflush() }' &

# VPN: new WireGuard handshakes (tunnel IP only)
declare -A HS
while read -r k t; do HS[$k]=$t; done < <(wg show wg0 latest-handshakes 2>/dev/null)
while sleep 5; do
  while read -r k t; do
    if [ "$t" != 0 ] && [ "${HS[$k]:-0}" != "$t" ]; then
      vip=$(wg show wg0 allowed-ips 2>/dev/null | awk -v k="$k" '$1==k{print $2}' | cut -d/ -f1)
      printf "%s  \033[36mVPN   %s handshake\033[0m\n" "$(date +%H:%M:%S)" "$vip"
    fi
    HS[$k]=$t
  done < <(wg show wg0 latest-handshakes 2>/dev/null)
done &

. /opt/nxd/dns/scripts/lib/live-sec.inc
wait
