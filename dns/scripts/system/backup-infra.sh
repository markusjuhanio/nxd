#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
set -euo pipefail
D=$(date +%F)
OUT=/home/markus/infra-backup-$D.tgz.gpg
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
mkdir -p "$W/state"; cd "$W"

ufw status numbered > state/ufw.txt
crontab -l -u root > state/root-crontab.txt 2>/dev/null || true
crontab -l -u markus > state/markus-crontab.txt 2>/dev/null || true
dpkg --get-selections > state/packages.txt
apt-mark showhold > state/hold.txt 2>/dev/null || true
ip -br addr > state/network.txt 2>/dev/null || true
nmcli -f NAME,TYPE,DEVICE connection show > state/connections.txt 2>/dev/null || true
systemctl list-unit-files --state=enabled,masked --no-legend > state/services.txt 2>/dev/null || true
hostname > state/hostname.txt
{ uname -a; caddy version; dnsdist --version 2>&1 | head -n1
  unbound -V | head -n1; pihole -v 2>&1; } > state/versions.txt 2>&1 || true
pihole-FTL --teleporter >/dev/null 2>&1 || echo "teleporter failed: export it from the web UI" >&2

LIST=""
for p in etc/caddy etc/ovh-dynhost.env opt/nxd/dns etc/systemd/system \
  etc/unbound etc/wireguard etc/pivpn etc/pihole etc/dnsmasq.d etc/ufw \
  etc/log2ram.conf etc/systemd/journald.conf.d etc/systemd/logind.conf etc/systemd/logind.conf.d etc/network/interfaces etc/dnsdist etc/motd etc/resolv.conf etc/apt/apt.conf.d/20auto-upgrades etc/apt/sources.list.d etc/apt/preferences.d etc/apt/keyrings etc/sysctl.d etc/default/cpufrequtils etc/default/ufw etc/default/grub etc/modprobe.d etc/logrotate.d/pihole etc/logrotate.d/admin-audit etc/tmpfiles.d/dnsdist-stats.conf etc/sudoers.d/10-timeout etc/cron.d var/spool/cron/crontabs/root \
  etc/tlp.conf etc/tlp.d etc/hostname etc/hosts etc/ssh \
  etc/NetworkManager/system-connections \
  usr/local/sbin usr/local/bin srv/profile \
  home/markus/configs home/markus/test-dot.sh \
  home/markus/.ssh home/markus/.bashrc home/markus/.hushlogin home/markus/.tmux.conf \
  var/lib/caddy/.local/share/caddy var/lib/admin-audit; do
  [ -e "/$p" ] && LIST="$LIST $p"
done
tar czf files.tgz -C / \
  --exclude='etc/pihole/pihole-FTL.db*' --exclude='etc/pihole/gravity*.db' --exclude='etc/pihole/listsCache' \
  --exclude='usr/local/bin/dnsproxy' \
  $LIST

if [ "${1:-}" = auto ]; then
  mountpoint -q /mnt/backup || { echo "backup disk not mounted" >&2; exit 1; }
  mkdir -p /mnt/backup/infra
  OUT=/mnt/backup/infra/infra-backup-$D.tgz.age
  tar czf - . | age -R /opt/nxd/dns/backup-recipient.txt -o "$OUT"
else
  tar czf - . | gpg --pinentry-mode loopback --symmetric --cipher-algo AES256 -o "$OUT"
  chown markus: "$OUT"
  echo "TS=$(date +%s)" > /var/lib/admin-audit/manual-backup.status
fi
echo "backup: $OUT"
