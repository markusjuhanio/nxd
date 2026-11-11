#!/bin/bash
# Collects evidence from the server after a suspected break-in, without changing anything that is being examined.
# Run a copy from the Mac, not the server's own copy (an intruder may have changed it):
#   scp collect-evidence.sh mini:/tmp/  &&  ssh -t mini sudo bash /tmp/collect-evidence.sh
# Writes /dev/shm/evidence-<host>-<time>.tgz (RAM, owned by the sudo user, 600) and a .sha256 next to it.
# The package holds secrets (/etc, /opt/nxd/dns/data): keep it encrypted, never share it.
[ "$EUID" -eq 0 ] || { echo "run as root: sudo bash $0" >&2; exit 1; }
set -u
umask 077
TS=$(date +%Y%m%d-%H%M%S)
NAME="evidence-$(hostname)-$TS"
W=$(mktemp -d /dev/shm/.ev.XXXXXX); trap 'rm -rf "$W"' EXIT
E="$W/$NAME"; mkdir -p "$E/state" "$E/files"
log() { echo "$*" >&2; }
# run <file> <command...>: command output and errors into state/<file>, never stop on errors
run() { local f=$1; shift; { echo "# $*"; echo "# $(date -Is)"; "$@"; } > "$E/state/$f" 2>&1; }

log "collecting volatile state first (it is lost on shutdown)..."
run date.txt date -Is
run uptime.txt uptime
run who.txt who -a
run w.txt w
run last.txt last -F -n 100
run lastb.txt lastb -F -n 100
run ps.txt ps auxwwf
run ss.txt ss -tupanw
run ip-addr.txt ip addr
run ip-route.txt ip route
run ip-neigh.txt ip neigh
run ufw.txt ufw status verbose
run iptables.txt iptables-save
run ip6tables.txt ip6tables-save
run nft.txt nft list ruleset
run services.txt systemctl list-units --type=service --all --no-pager
run timers.txt systemctl list-timers --all --no-pager
run unit-files.txt systemctl list-unit-files --no-pager
run lsmod.txt lsmod
run mount.txt mount
run df.txt df -h
run tmp.txt ls -laR /tmp /var/tmp /dev/shm
# open files of running processes: deleted-but-running programs show as "(deleted)"
run proc-exe.txt bash -c 'for p in /proc/[0-9]*; do printf "%s %s\n" "${p#/proc/}" "$(readlink "$p/exe" 2>/dev/null)"; done'
run crontabs.txt bash -c 'for u in $(cut -d: -f1 /etc/passwd); do c=$(crontab -l -u "$u" 2>/dev/null) && printf "== %s\n%s\n" "$u" "$c"; done'
run authorized-keys.txt bash -c 'for f in /root/.ssh/authorized_keys /home/*/.ssh/authorized_keys; do [ -e "$f" ] && { echo "== $f"; ls -l "$f"; cat "$f"; }; done'
run sudo-users.txt getent group sudo

log "checking installed packages against their checksums (takes a few minutes)..."
run dpkg-verify.txt dpkg --verify
run packages.txt dpkg -l
run apt-history.txt cat /var/log/apt/history.log

log "listing files changed in the last 7 days..."
run recent-files.txt find /etc /usr /opt /root /home /var/lib /var/spool /srv -xdev -type f -newermt '7 days ago' \
  -not -path '/var/lib/nxd-stats/*' -printf '%TY-%Tm-%Td %TH:%TM %u:%g %m %s %p\n'
run suid-files.txt find / -xdev -type f \( -perm -4000 -o -perm -2000 \) -printf '%TY-%Tm-%Td %u:%g %m %p\n'

log "copying logs and configuration..."
run journal.txt journalctl --since '-3 days' -o short-iso --no-pager
run kernel-log.txt journalctl _TRANSPORT=kernel --since '-3 days' -o short-iso --no-pager
for d in /var/lib/admin-audit /var/log /etc /opt/nxd /root/.ssh /srv; do
  [ -e "$d" ] && tar cf - --ignore-failed-read "$d" 2>/dev/null | tar xf - -C "$E/files" 2>/dev/null
done
for h in /home/*; do
  [ -d "$h/.ssh" ] && tar cf - "$h/.ssh" "$h"/.bash_history 2>/dev/null | tar xf - -C "$E/files" 2>/dev/null
done
[ -e /root/.bash_history ] && tar cf - /root/.bash_history 2>/dev/null | tar xf - -C "$E/files" 2>/dev/null

log "packing..."
(cd "$E" && find . -type f -exec sha256sum {} + > MANIFEST.sha256)
OUT="/dev/shm/$NAME.tgz"
tar czf "$OUT" -C "$W" "$NAME"
sha256sum "$OUT" | sed 's|  /dev/shm/|  |' > "$OUT.sha256"
U=${SUDO_USER:-root}
chown "$U": "$OUT" "$OUT.sha256"; chmod 600 "$OUT" "$OUT.sha256"
log "done: $OUT ($(du -h "$OUT" | cut -f1)). copy it to the Mac, compare the .sha256, then delete it from /dev/shm."
