# SEC: ssh logins, sudo commands and file changes (sourced by live.sh)
journalctl -f -n0 --no-pager -o short -t sshd-session -t sshd -t sudo 2>/dev/null | awk -W interactive -v tag="$TAG" '
function tg(ip,   cmd, r) { if (ip in C) return C[ip]; cmd = tag " " ip; r = ""; cmd | getline r; close(cmd); C[ip] = (r == "" ? "-" : r); return C[ip] }
{ u = ip = ""
  if ($0 ~ /sudo/) {
    u = $6
    if ($0 ~ /incorrect password attempt/) { printf "%s  \033[31mSUDO  wrong password · %s\033[0m\n", $3, u; fflush() }
    else if (match($0, /COMMAND=.*/)) {
      c = substr($0, RSTART + 8)
      if (c ~ /live\.sh/) next
      sub(/^\/[^ ]*\//, "", c)
      if (length(c) > 36) c = substr(c, 1, 35) "~"
      printf "%s  \033[33mSUDO  %s · %s\033[0m\n", $3, u, c; fflush()
    }
    next
  }
  for (i = 1; i <= NF; i++) {
    if ($i == "from") ip = $(i + 1)
    if ($i == "for") { u = $(i + 1); if (u == "invalid") u = $(i + 3) }
    if ($i == "user" && $(i - 1) == "Invalid") u = $(i + 1)
  }
  if ($0 ~ /Accepted /) { col = "\033[33m"; lab = "login" }
  else if ($0 ~ /Invalid user / || ($0 ~ /Failed / && $0 !~ /invalid user/)) { col = "\033[31m"; lab = "failed" }
  else next
  printf "%s  %sSSH   %s · %s · %s · %s\033[0m\n", $3, col, lab, u, ip, (ip ~ /^[0-9.]+$/ ? tg(ip) : "-"); fflush() }' &

tail -n0 -F /var/lib/admin-audit/files.log 2>/dev/null | awk -W interactive '{
  t = substr($1, 12, 8); r = substr($0, index($0, " ") + 1)
  if (length(r) > 36) r = substr(r, 1, 35) "~"
  printf "%s  \033[31mFILE  changed · %s\033[0m\n", t, r; fflush() }' &

journalctl -k -f -n0 --no-pager -o short 2>/dev/null | awk -W interactive '/DNSDIST-OUT/ {
  d = p = ""
  for (i = 1; i <= NF; i++) { if ($i ~ /^DST=/) d = substr($i, 5); if ($i ~ /^DPT=/) p = substr($i, 5) }
  printf "%s  \033[31mOUT   dnsdist · %s:%s blocked\033[0m\n", $3, d, p; fflush() }' &
