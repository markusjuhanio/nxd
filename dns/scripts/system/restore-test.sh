#!/bin/bash
# restore-test: decrypt a backup into a temp dir and check that a restore has everything it needs
# usage: restore-test.sh [--key <age-identity-file>] <backup-file>
# mac-side only: .gpg decrypts via gpg's own passphrase prompt, .age needs --key.
# prints PASS/FAIL/INFO per item, never file contents or secrets, deletes the temp copy.
set -uo pipefail

usage() { echo "usage: restore-test.sh [--key <age-identity-file>] <backup-file>" >&2; exit 2; }

KEY=""
while [ $# -gt 0 ]; do
  case "$1" in
    --key) [ $# -ge 2 ] || usage; KEY=$2; shift 2 ;;
    -h|--help) usage ;;
    *) [ -z "${BAK:-}" ] || usage; BAK=$1; shift ;;
  esac
done
[ -n "${BAK:-}" ] && [ -f "$BAK" ] || usage

W=$(mktemp -d) || exit 1
trap 'rm -rf "$W"' EXIT
ROOT=$W/root
ROOTFS=$W/rootfs
mkdir -p "$ROOT" "$ROOTFS"

pass=0; fail=0
ok()  { printf 'PASS %s\n' "$1"; pass=$((pass+1)); }
bad() { printf 'FAIL %s (needed by %s)\n' "$1" "$2"; fail=$((fail+1)); }
inf() { printf 'INFO %s: %s\n' "$1" "$2"; }

# decrypt the outer tar into $ROOT
case "$BAK" in
  *.gpg)
    gpg -d "$BAK" > "$W/outer.tar" 2>"$W/gpg.err" || { echo "FAIL decrypt: gpg could not decrypt $BAK"; sed 's/^/  /' "$W/gpg.err" | grep -v 'passphrase\|Pinentry' | head -5; exit 1; }
    ;;
  *.age)
    [ -n "$KEY" ] && [ -f "$KEY" ] || { echo "FAIL decrypt: .age backup needs --key <identity-file>"; exit 1; }
    age -d -i "$KEY" "$BAK" > "$W/outer.tar" 2>"$W/age.err" < /dev/null || { echo "FAIL decrypt: age could not decrypt $BAK"; head -3 "$W/age.err"; exit 1; }
    ;;
  *) echo "FAIL decrypt: unknown backup type (expected .gpg or .age)"; exit 1 ;;
esac

if ! tar xf "$W/outer.tar" -C "$ROOT" 2>"$W/tar.err" < /dev/null; then
  echo "FAIL extract: outer archive is not a readable tar"
  exit 1
fi

# outer archive checks (consumers: docs/manual/05-recovery.md:40, docs/ki/dns/04-operations-and-deploy.md:124)
if [ -f "$ROOT/files.tgz" ] && tar tzf "$ROOT/files.tgz" >/dev/null 2>&1 < /dev/null; then
  ok "files.tgz"
else
  bad "files.tgz" "manual/05-recovery.md:40"
fi

shopt -s nullglob
zips=("$ROOT"/*.zip)
if [ ${#zips[@]} -ge 1 ]; then
  if unzip -t "${zips[0]}" >/dev/null 2>&1 < /dev/null; then ok "teleporter zip (${#zips[@]} found)"; else bad "teleporter zip" "04-operations-and-deploy.md:124"; fi
else
  bad "teleporter zip" "04-operations-and-deploy.md:124"
fi

# extract files.tgz for the path checks
if [ -f "$ROOT/files.tgz" ]; then
  tar xzf "$ROOT/files.tgz" -C "$ROOTFS" 2>/dev/null < /dev/null || true
fi

need_dir() { # $1 label, $2 path inside rootfs, $3 consumer
  if [ -d "$ROOTFS/$2" ]; then ok "$1"; else bad "$1" "$3"; fi
}
need_file() {
  if [ -f "$ROOTFS/$2" ]; then ok "$1"; else bad "$1" "$3"; fi
}
info_path() { # $1 label, $2 path inside rootfs, $3 note
  if [ -e "$ROOTFS/$2" ]; then inf "$1" "present"; else inf "$1" "absent ($3)"; fi
}

# restore runbook wholesale copies: docs/manual/05-recovery.md:61
for p in etc opt srv usr/local var/lib/caddy var/lib/admin-audit home/markus; do
  need_dir "$p/" "$p" "manual/05-recovery.md:61"
done

# items named by restore steps
need_dir "opt/nxd/dns/" "opt/nxd/dns" "manual/05-recovery.md:69"
need_dir "opt/nxd/dns/data/" "opt/nxd/dns/data" "04-operations-and-deploy.md:137-138"
need_file "opt/nxd/dns/data/users.lua" "opt/nxd/dns/data/users.lua" "04-operations-and-deploy.md:137-138"
need_file "opt/nxd/dns/data/limits.lua" "opt/nxd/dns/data/limits.lua" "04-operations-and-deploy.md:137-138"
need_file "opt/nxd/dns/backup-recipient.txt" "opt/nxd/dns/backup-recipient.txt" "backup-infra.sh:43"
need_file "etc/caddy/Caddyfile" "etc/caddy/Caddyfile" "deploy.sh:101"
need_dir "etc/pihole/" "etc/pihole" "manual/05-recovery.md:63"
need_file "etc/dnsdist/dnsdist.conf" "etc/dnsdist/dnsdist.conf" "deploy.sh:103"
need_dir "etc/unbound/" "etc/unbound" "deploy.sh:104"
need_dir "etc/systemd/system/" "etc/systemd/system" "04-operations-and-deploy.md:119"
need_dir "etc/ufw/" "etc/ufw" "manual/05-recovery.md:71"
need_file "etc/ufw/before.rules" "etc/ufw/before.rules" "manual/05-recovery.md:71"
need_file "etc/cron.d/nxd" "etc/cron.d/nxd" "manual/05-recovery.md:71"
need_file "etc/resolv.conf" "etc/resolv.conf" "manual/05-recovery.md:71"

# caddy-side wildcard certs consumed by sync-dnsdist-cert.sh:6 — count only, never print names
certdirs=("$ROOTFS/var/lib/caddy/.local/share/caddy/certificates/"*/*/)
if [ ${#certdirs[@]} -ge 1 ]; then ok "caddy wildcard certs (${#certdirs[@]})"; else bad "caddy wildcard certs" "sync-dnsdist-cert.sh:6"; fi

# produced but no restore-step consumer: reported, not failed (state/ is in the outer archive)
info_outer() { if [ -e "$ROOT/$2" ]; then inf "$1" "present"; else inf "$1" "absent ($3)"; fi; }
info_outer "state/packages.txt" "state/packages.txt" "rebuild reference, backup-infra.sh:12"
info_outer "state/versions.txt" "state/versions.txt" "rebuild reference, backup-infra.sh:18"
info_outer "state/hostname.txt" "state/hostname.txt" "rebuild reference, backup-infra.sh:17"
info_outer "state/ufw.txt" "state/ufw.txt" "rebuild reference, backup-infra.sh:9"
info_path "etc/ssh/" "etc/ssh" "sshd_config.d via manifest:12, not in restore docs"
info_path "etc/NetworkManager/system-connections/" "etc/NetworkManager/system-connections" "not in restore docs"
info_path "home/markus/configs/" "home/markus/configs" "not in restore docs"
info_path "home/markus/.ssh/" "home/markus/.ssh" "not in restore docs"
info_path "var/spool/cron/crontabs/root" "var/spool/cron/crontabs/root" "not in restore docs"
info_path "etc/apt/apt.conf.d/20auto-upgrades" "etc/apt/apt.conf.d/20auto-upgrades" "not in restore docs"
info_path "etc/apt/sources.list.d/" "etc/apt/sources.list.d" "apt repo lists, dns/manifest:31; older backups lack it"
info_path "etc/apt/preferences.d/" "etc/apt/preferences.d" "apt repo pinning, dns/manifest:32; older backups lack it"
info_path "etc/apt/keyrings/" "etc/apt/keyrings" "apt repo keys, dns/apt/dnsdist-21.list:1; older backups lack it, fetch per manual/05-recovery.md:65"
info_path "etc/dnsdist/tls/" "etc/dnsdist/tls" "recreated by sync-dnsdist-cert.sh:8"
info_path "usr/local/bin/" "usr/local/bin" "links recreated by deploy.sh:120-123"
info_path "usr/local/sbin/" "usr/local/sbin" "links recreated by deploy.sh:120-123"
info_path "srv/profile/" "srv/profile" "covered by srv/ check"

echo "---"
echo "result: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
