#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Rebuilds Caddy with ovh + layer4 and swaps the binary safely.
# --build-only: build and check the modules, do not install.
set -euo pipefail
export PATH=$PATH:/usr/local/go/bin:/home/markus/go/bin
WORK=$(mktemp -d); trap 'rm -rf "$WORK"' EXIT

echo "old version: $(caddy version)"
GOMAXPROCS=2 xcaddy build \
  --with github.com/caddy-dns/ovh \
  --with github.com/mholt/caddy-l4 \
  --output "$WORK/caddy"

MODS=$("$WORK/caddy" list-modules)
grep -q ovh <<<"$MODS"    || { echo "ovh module missing" >&2; exit 1; }
grep -q layer4 <<<"$MODS" || { echo "layer4 module missing" >&2; exit 1; }
echo "new version: $("$WORK/caddy" version)"

if [ "${1:-}" = "--build-only" ]; then
  echo "build ok, not installed"
  exit 0
fi

sudo bash -c "set -a; . /opt/nxd/dns/config.env; . /etc/caddy/ovh.env; set +a; '$WORK/caddy' validate --config /etc/caddy/Caddyfile"
sudo chown -R caddy:caddy /var/log/caddy

sudo cp /usr/bin/caddy /usr/bin/caddy.prev
sudo systemctl stop caddy
sudo install -m 755 "$WORK/caddy" /usr/bin/caddy
sudo systemctl start caddy
sleep 3

if systemctl is-active --quiet caddy; then
  echo "ok: Caddy running, version $(caddy version)"
else
  echo "Caddy failed to start, restoring previous binary" >&2
  sudo install -m 755 /usr/bin/caddy.prev /usr/bin/caddy
  sudo systemctl start caddy
  exit 1
fi

