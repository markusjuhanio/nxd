#!/bin/bash
# deploy: sync the repo clone to the server, validate, restart only what changed
# usage: deploy [status|dry-run|<commit>]
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
set -uo pipefail
REPO=/opt/nxd/repo
STATE=/var/lib/nxd-deploy
PREV=$STATE/prev
MODE=${1:-apply}
mkdir -p "$STATE"
cd "$REPO" || exit 1

if [ "$MODE" != status ]; then
  git fetch -q || { echo "git fetch failed"; exit 1; }
  case "$MODE" in
    apply|dry-run) git checkout -q main && git merge -q --ff-only origin/main || { echo "cannot fast-forward main"; exit 1; } ;;
    *) git checkout -q "$MODE" || { echo "unknown commit: $MODE"; exit 1; } ;;
  esac
fi
if [ -z "${NXD_DEPLOY_REEXEC:-}" ] && [ "$MODE" != status ]; then
  export NXD_DEPLOY_REEXEC=1
  exec "$REPO/dns/deploy.sh" "$@"
fi

HEAD_ID=$(git rev-parse --short HEAD)
LAST=$(cat "$STATE/last" 2>/dev/null || true)
echo "repo: $HEAD_ID · deployed: ${LAST:-none}"
if [ -n "$LAST" ] && [ "$LAST" != "$HEAD_ID" ]; then git log --oneline "$LAST..HEAD" 2>/dev/null | head -10; fi

CH=()
while IFS='|' read -r r s o m a || [ -n "$r" ]; do
  case "$r" in ''|\#*) continue ;; esac
  src=$REPO/$r
  if [ "$m" = dir ]; then
    if [ -n "$(rsync -rlpc --dry-run --out-format=%n "$src" "$s" 2>/dev/null | grep -v '/$' | head -1)" ]; then CH+=("$r|$s|$o|$m|$a"); fi
  elif ! cmp -s "$src" "$s" || [ "$(stat -c %a "$s" 2>/dev/null)" != "$m" ] || [ "$(stat -c %U:%G "$s" 2>/dev/null)" != "$o" ]; then
    CH+=("$r|$s|$o|$m|$a")
  fi
done < "$REPO/dns/manifest"

if [ ${#CH[@]} -eq 0 ]; then
  echo "server is in sync with the repo"
  [ "$MODE" = status ] || [ "$MODE" = dry-run ] || echo "$HEAD_ID" > "$STATE/last"
  exit 0
fi
echo "files that differ:"
for c in "${CH[@]}"; do echo "  ${c%%|*}"; done
case "$MODE" in status|dry-run) exit 0 ;; esac

read -r -p "apply these changes? (y/n) " ans
[ "$ans" = y ] || { echo "cancelled"; exit 0; }

command -v node >/dev/null 2>&1 || { echo "node is not installed"; exit 1; }
node_v=$(node --version)
node_have=$(echo "$node_v" | sed 's/^v//; s/\..*//')
node_want=$(sed -n 's/.*"node"[[:space:]]*:[[:space:]]*"\([0-9][0-9]*\).*/\1/p' "$REPO/package.json" | head -n 1)
[ -n "$node_want" ] || { echo "cannot read node major from package.json"; exit 1; }
[ "$node_have" = "$node_want" ] || { echo "node $node_want.x required, found ${node_v#v}"; exit 1; }
for f in $(find "$REPO/dns" "$REPO/core" -name '*.ts'); do
  node --check "$f" || { echo "syntax error: $f"; exit 1; }
done
for f in $(find "$REPO/dns/scripts" -name '*.sh'); do
  bash -n "$f" || { echo "syntax error: $f"; exit 1; }
done
for c in "${CH[@]}"; do
  IFS='|' read -r r s o m a <<< "$c"
  case "$s" in /etc/sudoers.d/*) visudo -cf "$REPO/$r" >/dev/null || { echo "sudoers invalid: $r"; exit 1; } ;; esac
done

for f in "$REPO"/dns/lists/*.txt; do
  [ -e "$f" ] || continue
  bad=$(grep -vnE "^(!.*|\|\|[a-z0-9-]+(\.[a-z0-9-]+)+\^|[a-z0-9-]+(\.[a-z0-9-]+)+)?$" "$f" | head -n 3)
  [ -z "$bad" ] || { echo "invalid list line in ${f#$REPO/}:"; echo "$bad"; exit 1; }
done
f="$REPO/dns/pihole/settings"
if [ -e "$f" ]; then
  bad=$(grep -vnE '^(#.*|[A-Za-z0-9_.]+ [^ ]+)?$' "$f" | head -n 3)
  [ -z "$bad" ] || { echo "invalid line in dns/pihole/settings:"; echo "$bad"; exit 1; }
fi
rm -rf "$PREV"; mkdir -p "$PREV"
ACT=()
for c in "${CH[@]}"; do
  IFS='|' read -r r s o m a <<< "$c"
  if [ "$m" = dir ]; then
    mkdir -p "$s" && rsync -rlpc --backup --backup-dir="$PREV$s" "$REPO/$r" "$s" \
      || { echo "copy failed: $r, deploy stopped (not marked as deployed)"; exit 1; }
  else
    if [ -e "$s" ]; then mkdir -p "$PREV$(dirname "$s")"; cp -p "$s" "$PREV$s"; fi
    install -D -o "${o%:*}" -g "${o#*:}" -m "$m" "$REPO/$r" "$s"
  fi
  case "$s" in
    /etc/systemd/system/*.service.d/*) ACT+=("daemon-reload" "restart:$(basename "$(dirname "$s")" .d)") ;;
    /etc/systemd/system/*.timer) ACT+=("daemon-reload" "restart:$(basename "$s")") ;;
    /etc/systemd/system/*) ACT+=("daemon-reload") ;;
  esac
  [ "$a" = none ] || ACT+=("$a")
done

restore() {
  (cd "$PREV" && find . -type f | while read -r f; do cp -p "$PREV/$f" "/${f#./}"; done)
}
fail() {
  echo "validation failed: $1 - restoring previous files"
  restore; systemctl daemon-reload; exit 1
}

ACTS=$(printf '%s\n' "${ACT[@]:-}" | sort -u)
has() { [[ "$ACTS" == *"$1"* ]]; }
if has caddy; then
  ( set -a; . /opt/nxd/dns/config.env; set +a; caddy adapt --config /etc/caddy/Caddyfile >/dev/null 2>&1 ) || fail caddy
fi
if has dnsdist; then dnsdist --check-config -C /etc/dnsdist/dnsdist.conf >/dev/null 2>&1 || fail dnsdist; fi
if has unbound; then unbound-checkconf >/dev/null 2>&1 || fail unbound; fi
if has ssh; then sshd -t 2>/dev/null || fail sshd; fi

for x in $ACTS; do
  case "$x" in
    apt-install:*) apt-get update && apt-get install -y "${x#apt-install:}" || { echo "apt update/install failed: ${x#apt-install:}; rerun: apt-get update && apt-get install -y ${x#apt-install:}"; exit 1; } ;;
    daemon-reload) systemctl daemon-reload ;;
    gravity) pihole -g >/dev/null || echo "gravity update failed" ;;
    pihole-config) grep -vE '^(#|$)' /opt/nxd/dns/pihole/settings | while read -r k v; do
        pihole-FTL --config "$k" "$v" >/dev/null 2>&1 || echo "pihole setting failed: $k"
      done ;;
    ufw-reload) ufw reload >/dev/null || { restore; ufw reload >/dev/null; echo "ufw reload failed, previous rules restored"; exit 1; } ;;
    reload:*) systemctl reload "${x#*:}" ;;
    restart:*) systemctl restart "${x#*:}" ;;
  esac
done

while IFS='|' read -r l t || [ -n "$l" ]; do
  [ -n "$l" ] || continue
  [ "$(readlink "$l" 2>/dev/null)" = "$t" ] || { ln -sfn "$t" "$l"; echo "link: $l"; }
done < "$REPO/dns/links"

echo "$HEAD_ID" > "$STATE/last"
echo "$(date '+%F %T') deployed $HEAD_ID: ${#CH[@]} changed" >> /var/log/nxd-deploy.log
echo "deployed $HEAD_ID. run file-check accept, then check"
