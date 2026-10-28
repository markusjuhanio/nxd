# sets RLIP (per-IP refusals), RLUSR (per-user refusals), RLTOP (top users)
RLF=/run/dnsdist/ratelimit.stats
RLIP=0; RLUSR=0; RLTOP=""
if [ -r "$RLF" ]; then
  RLIP=$(awk -F= '$1=="ip"{s+=$2}END{print s+0}' "$RLF")
  RLUSR=$(awk -F= '$1!="ip"{s+=$2}END{print s+0}' "$RLF")
  RLTOP=$(awk -F= '$1!="ip"{print $2" "$1}' "$RLF" | sort -rn | head -3 | awk '{printf "%s%s %s", (NR>1?", ":""), $2, $1}')
fi
rl_rows() {
  [ -r "$RLF" ] || return 0
  awk -F= '{print $2" "$1}' "$RLF" | sort -rn | awk '{ printf "  %6s · %s\n", $1, ($2=="ip" ? "per-IP limit" : $2) }'
}
